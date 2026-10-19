use crate::{*, db};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use rand_core::OsRng;
use rusqlite::{Connection, params, OptionalExtension};
use sha2::{Digest,Sha256};

#[derive(Clone,Debug)]
pub struct Actor { pub id:String,pub store:String,pub role:String,pub token_hash:String }
impl Actor {
 pub fn staff(&self)->Result<()> {if self.role=="manager" || self.role=="employee"{Ok(())}else{Err(denied())}}
 pub fn manager(&self)->Result<()> {if self.role=="manager"{Ok(())}else{Err(denied())}}
}
pub fn digest(s:&str)->String{format!("{:x}",Sha256::digest(s.as_bytes()))}
pub fn token_hash(config:&Config,token:&str)->String{digest(&format!("{}:{token}",config.session_key))}
pub fn password(v:&Value)->Result<String>{
 // Passwords must not be trimmed: spaces are meaningful.
 let p=v.get("password").and_then(Value::as_str).ok_or_else(||bad("Password is required"))?;
 if p.len()<12||p.len()>128{return Err(bad("Password must be between 12 and 128 bytes"));}
 Argon2::default().hash_password(p.as_bytes(),&SaltString::generate(&mut OsRng)).map(|h|h.to_string()).map_err(|_|Error(500,"Password processing failed".into()))
}
pub fn phone(v:&Value,key:&str)->Result<String>{
 let p=text(v,key,12,12)?;
 if !p.starts_with("+216")||!p[4..].bytes().all(|b|b.is_ascii_digit()){return Err(bad("Phone must use +216XXXXXXXX"));} Ok(p.into())
}
pub fn limit(db:&Connection,key:&str,max:i64)->Result<()> {
 db.execute("INSERT INTO rate_limits(key,attempts,reset_at) VALUES(?1,1,?2) ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN reset_at<=?3 THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<=?3 THEN ?2 ELSE reset_at END",params![key,now()+60,now()])?;
 let attempts:i64=db.query_row("SELECT attempts FROM rate_limits WHERE key=?1",[key],|r|r.get(0))?;
 if attempts>max{return Err(Error(429,"Too many attempts; wait one minute".into()));} Ok(())
}
pub fn actor(db:&Connection,config:&Config,token:&str)->Result<Actor>{
 if token.len()!=64{return Err(Error(401,"Please sign in".into()));}
 let hash=token_hash(config,token);
 let a=db.query_row("SELECT u.id,s.store_id,u.role,u.full_name FROM sessions s JOIN users u ON u.id=s.user_id JOIN stores st ON st.id=s.store_id WHERE s.token_hash=?1 AND s.expires_at>?2 AND u.is_active=1 AND st.is_active=1 AND (st.expires_at IS NULL OR st.expires_at>?2) AND ((u.role='manager' AND st.owner_id=u.id) OR (u.role<>'manager' AND u.store_id=s.store_id))",params![hash,now()],|r|Ok(Actor{id:r.get(0)?,store:r.get(1)?,role:r.get(2)?,token_hash:hash.clone()})).optional()?;
 a.ok_or_else(||Error(401,"Session expired or account disabled".into()))
}
pub fn session(db:&Connection,config:&Config,user:&str,store:&str)->Result<Value>{
 let token=format!("{}{}",uuid::Uuid::new_v4().simple(),uuid::Uuid::new_v4().simple());
 db.execute("DELETE FROM sessions WHERE expires_at<=?1",[now()])?;
 db.execute("INSERT INTO sessions(token_hash,user_id,store_id,expires_at) VALUES(?1,?2,?3,?4)",params![token_hash(config,&token),user,store,now()+43200])?;
 let a=actor(db,config,&token)?;
 Ok(json!({"success":true,"token":token,"user":profile(db,&a)?}))
}
pub fn profile(db:&Connection,a:&Actor)->Result<Value>{
 db::one(db,"SELECT u.id,u.full_name,u.phone,u.role,s.id store_id,s.name store_name,s.store_code,s.plan_type,s.orders_enabled,s.delivery_fee,s.address,s.phone store_phone,s.expires_at FROM users u JOIN stores s ON s.id=?2 WHERE u.id=?1",&[&a.id,&a.store])
}
pub fn login(db:&mut Connection,config:&Config,input:&Input)->Result<Value>{
 limit(db,&format!("login-ip:{}",input.peer),120)?;
 let phone=phone(&input.body,"phone")?;
 let role=text(&input.body,"role",1,16)?;
 if !["manager","employee","client"].contains(&role){return Err(bad("Invalid role"));}
 limit(db,&format!("login:{}:{role}",digest(&phone)),5)?;
 let pass=input.body.get("password").and_then(Value::as_str).filter(|p|p.len()<=128).ok_or_else(||bad("Invalid password"))?;
 let user=db::rows(db,"SELECT id,store_id,password_hash,is_active FROM users WHERE phone=?1 AND role=?2",&[&phone,&role])?.into_iter().next();
 // An absent account still performs an expensive password operation.
 static DUMMY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
 let dummy=if user.is_none(){Some(DUMMY.get_or_init(||password(&json!({"password":"constant-dummy-password"})).expect("Argon2 initialization failed")).as_str())}else{None};
 let hash=user.as_ref().and_then(|u|u["password_hash"].as_str()).or(dummy).ok_or_else(||Error(401,"Invalid phone or password".into()))?;
 let valid=PasswordHash::new(hash).ok().is_some_and(|h|Argon2::default().verify_password(pass.as_bytes(),&h).is_ok());
 let user=user.filter(|u|u["is_active"]==1);
 if !valid||user.is_none(){return Err(Error(401,"Invalid phone or password".into()));}
 let user=user.unwrap();
 let tx=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
 let response=session(&tx,config,user["id"].as_str().unwrap(),user["store_id"].as_str().unwrap())?;
 tx.commit()?; Ok(response)
}
pub fn register(db:&mut Connection,config:&Config,input:&Input,client:bool)->Result<Value>{
 if !client && !config.registration{return Err(Error(403,"Public store registration is disabled".into()));}
 limit(db,&format!("register:{}",input.peer),5)?;
 let name=text(&input.body,"full_name",2,150)?;
 let phone=phone(&input.body,"phone")?;
 let hash=password(&input.body)?;
 let tx=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
 let user=id();
 let store=if client {
  let code=text(&input.body,"store_code",1,40)?;
  db::one(&tx,"SELECT id FROM stores WHERE store_code=?1 AND is_active=1 AND orders_enabled=1 AND (expires_at IS NULL OR expires_at>?2)",&[&code,&now()])?["id"].as_str().unwrap().to_string()
 }else{
  let store=id(); let store_name=text(&input.body,"store_name",2,200)?;
  tx.execute("INSERT INTO stores(id,owner_id,name,store_code,phone) VALUES(?1,?2,?3,?4,?5)",params![store,user,store_name,id()[..8].to_uppercase(),phone])?; store
 };
 tx.execute("INSERT INTO users(id,store_id,full_name,phone,password_hash,role) VALUES(?1,?2,?3,?4,?5,?6)",params![user,store,name,phone,hash,if client{"client"}else{"manager"}])?;
 if client {tx.execute("INSERT INTO clients(id,store_id,full_name,phone,user_id) VALUES(?1,?2,?3,?4,?5)",params![id(),store,name,phone,user])?;}
 let response=session(&tx,config,&user,&store)?; tx.commit()?; Ok(response)
}
