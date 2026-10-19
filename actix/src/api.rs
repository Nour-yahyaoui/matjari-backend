use crate::{*, auth::{self,Actor}, db, inventory, operations};
use rusqlite::{Connection,params,TransactionBehavior};

pub fn dispatch(config:&Config,input:Input)->Result<Value>{
 let mut db=db::connect(config)?;
 if input.path=="/api/health" && input.method=="GET" {
  db.query_row("SELECT 1",[],|r|r.get::<_,i64>(0))?;return Ok(json!({"success":true,"service":"matjari-actix","schema":1}));
 }
 // Rate-limit housekeeping is bounded and stores no raw phone numbers/tokens.
 db.execute("DELETE FROM rate_limits WHERE reset_at<?1",[now()-3600])?;
 if input.method=="POST" {
  match input.path.as_str(){
   "/api/auth/login"=>return auth::login(&mut db,config,&input),
   "/api/auth/register"=>return auth::register(&mut db,config,&input,false),
   "/api/auth/client/register"=>return auth::register(&mut db,config,&input,true),_=>{}
  }
 }
 if input.path.starts_with("/api/admin/"){return operations::admin(&mut db,config,&input);}
 let a=auth::actor(&db,config,&input.token)?;
 auth::limit(&db,&format!("api:{}",a.id),600)?;
 if input.path=="/api/auth/password" { auth::limit(&db,&format!("password:{}",a.id),5)?; }
 if input.method=="GET" { return read(&db,&a,&input); }
 if !["POST","PUT","PATCH","DELETE"].contains(&input.method.as_str()){return Err(Error(405,"Method not allowed".into()));}
 let tx=db.transaction_with_behavior(TransactionBehavior::Immediate)?;
 // Revalidate INSIDE the write transaction: disabling a user cannot race a write.
 let a=auth::actor(&tx,config,&input.token)?;
 if input.path=="/api/auth/logout"&&input.method=="POST"{
  tx.execute("DELETE FROM sessions WHERE token_hash=?1",[&a.token_hash])?;tx.commit()?;return Ok(json!({"success":true}));
 }
 if input.key.len()<16||input.key.len()>100||!input.key.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'-') {return Err(bad("An Idempotency-Key header of 16–100 alphanumeric/hyphen characters is required"));}
 let fingerprint=auth::digest(&format!("{}:{}:{}",input.method,input.path,input.body));
 let cached=db::rows(&tx,"SELECT fingerprint,response FROM request_keys WHERE user_id=?1 AND store_id=?2 AND key=?3",&[&a.id,&a.store,&input.key])?;
 if let Some(row)=cached.first(){
  if row["fingerprint"].as_str()!=Some(fingerprint.as_str()){return Err(Error(409,"Request key was already used for a different action".into()));}
  return serde_json::from_str(row["response"].as_str().unwrap_or("null")).map_err(|_|Error(500,"Stored response is invalid".into()));
 }
 let result=write(&tx,&a,&input)?;
 tx.execute("INSERT INTO request_keys(user_id,store_id,key,fingerprint,response) VALUES(?1,?2,?3,?4,?5)",params![a.id,a.store,input.key,fingerprint,result.to_string()])?;
 tx.commit()?;Ok(result)
}
fn read(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 if i.path=="/api/auth/validate-session"{return Ok(json!({"success":true,"user":auth::profile(db,a)?}));}
 if i.path=="/api/orders"||i.path.starts_with("/api/orders/"){return operations::orders_read(db,a,i);}
 if a.role=="client" && i.path=="/api/products" { let mut response=inventory::products(db,a,i)?;if let Some(products)=response["products"].as_array_mut(){for product in products{if let Some(obj)=product.as_object_mut(){obj.remove("latest_cost_price");}}}return Ok(response);}
 a.staff()?;
 match i.path.as_str(){
  "/api/products"|"/api/products/search"|"/api/barcode"=>inventory::products(db,a,i),
  "/api/stock"|"/api/stock/movements"|"/api/stock/damage-list"=>inventory::stock_read(db,a,i),
  "/api/sales"=>inventory::sales_read(db,a,i),
  "/api/dashboard/stats"|"/api/dashboard/global"|"/api/financials/daily"|"/api/financials/summary"|"/api/reports/daily"=>operations::reports(db,a,i),
  "/api/employees"|"/api/clients"|"/api/debts"|"/api/stores"|"/api/audit"=>operations::lists(db,a,i),
  _ if i.path.starts_with("/api/sales/")=>inventory::sale_detail(db,a,i),
  _=>Err(missing())
 }
}
fn write(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 if i.path=="/api/orders"||i.path.starts_with("/api/orders/"){return operations::orders_write(db,a,i);}
 if i.path=="/api/auth/password"{return operations::update(db,a,i);}
 a.staff()?;
 match (i.method.as_str(),i.path.as_str()){
  ("POST","/api/products")=>inventory::create_product(db,a,&i.body),
  ("POST","/api/stock")=>inventory::restock(db,a,&i.body),
  ("POST","/api/stock/damage")=>inventory::damage(db,a,&i.body),
  ("POST","/api/sales")=>inventory::sell(db,a,&i.body),
  ("POST","/api/employees")|("POST","/api/clients")|("POST","/api/debts")|("POST","/api/stores")=>operations::create(db,a,i),
  _ if i.path.starts_with("/api/products/")=>inventory::update_product(db,a,i),
  _ if i.path.starts_with("/api/sales/")=>inventory::void_sale(db,a,i),
  _ if i.path.starts_with("/api/employees/")||i.path.starts_with("/api/debts/")||i.path.starts_with("/api/stores/")||i.path=="/api/auth/password"=>operations::update(db,a,i),
  _=>Err(missing())
 }
}
pub fn pagination(i:&Input)->Result<(i64,i64,String)>{
 let limit=i.query.get("limit").map(|s|s.parse::<i64>()).transpose().map_err(|_|bad("Invalid limit"))?.unwrap_or(25).clamp(1,100);
 let page=i.query.get("page").map(|s|s.parse::<i64>()).transpose().map_err(|_|bad("Invalid page"))?.unwrap_or(1).clamp(1,100000);
 let search=i.query.get("search").cloned().unwrap_or_default();if search.len()>120{return Err(bad("Search too long"));} Ok((limit,(page-1)*limit,search))
}
pub fn path_id(i:&Input,index:usize)->Result<&str>{i.path.split('/').nth(index).filter(|s|uuid::Uuid::parse_str(s).is_ok()).ok_or_else(||bad("Invalid record ID"))}
