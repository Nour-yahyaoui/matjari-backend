use super::*;
use rusqlite::params;
struct Fixture {config:Config}
impl Fixture {
 fn new()->Self {
  let config=Config{database:std::env::temp_dir().join(format!("matjari-test-{}.sqlite",id())).to_string_lossy().into(),session_key:"test-only-secret-of-at-least-32-characters".into(),registration:true,admin_key:Some("test-admin-key-of-at-least-32-characters".into())};
  db::initialize(&config).unwrap();Self{config}
 }
 fn request(&self,method:&str,path:&str,token:&str,body:Value)->Result<Value>{self.keyed(method,path,token,body,&id())}
 fn keyed(&self,method:&str,path:&str,token:&str,body:Value,key:&str)->Result<Value>{
  api::dispatch(&self.config,Input{method:method.into(),path:path.into(),query:HashMap::new(),body,token:token.into(),key:key.into(),peer:"test".into(),admin:String::new()})
 }
 fn owner(&self,phone:&str)->Value {
  self.request("POST","/api/auth/register","",json!({"full_name":"Store owner","store_name":"Test store","phone":phone,"password":"test-password-123456"})).unwrap()
 }
}
impl Drop for Fixture {fn drop(&mut self){for suffix in ["","-wal","-shm"]{let _=std::fs::remove_file(format!("{}{suffix}",self.config.database));}}}
#[test]
fn money_is_exact_and_bounded(){
 for (s,n) in [("0.001",1),("12.340",12340),("1.2",1200),("999999.999",999999999)]{assert_eq!(money(&json!({"p":s}),"p",false).unwrap(),n);}
 for value in [json!(0.1),json!("-1"),json!("1.0001"),json!("NaN"),json!("1000000.000"),json!("0")]{assert!(money(&json!({"p":value}),"p",false).is_err());}
 assert_eq!(money(&json!({"p":"0"}),"p",true).unwrap(),0);
}
#[test]
fn fresh_database_is_ready(){let f=Fixture::new();let r=f.request("GET","/api/health","",json!({})).unwrap();assert_eq!(r["service"],"matjari-actix");}
