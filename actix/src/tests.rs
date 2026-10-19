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
#[test]
fn authentication_sessions_are_hashed_revocable_and_expiring(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();
 let db=db::connect(&f.config).unwrap();
 let stored:String=db.query_row("SELECT token_hash FROM sessions",[],|r|r.get(0)).unwrap();assert_ne!(stored,token);
 let profile=f.request("GET","/api/auth/validate-session",token,json!({})).unwrap();assert!(profile["user"].get("password_hash").is_none());assert!(profile.get("token").is_none());
 f.request("POST","/api/auth/logout",token,json!({})).unwrap();assert_eq!(f.request("GET","/api/products",token,json!({})).unwrap_err().0,401);
 let login=f.request("POST","/api/auth/login","",json!({"phone":"+21612345678","role":"manager","password":"test-password-123456"})).unwrap();
 let token=login["token"].as_str().unwrap();db.execute("UPDATE sessions SET expires_at=0",[]).unwrap();
 assert_eq!(f.request("GET","/api/products",token,json!({})).unwrap_err().0,401);
}
#[test]
fn weak_passwords_and_invalid_credentials_are_rejected(){
 let f=Fixture::new();
 assert_eq!(f.request("POST","/api/auth/register","",json!({"full_name":"Name","store_name":"Store","phone":"+21612345678","password":"weak"})).unwrap_err().0,400);
 f.owner("+21612345678");
 for _ in 0..5 {assert_eq!(f.request("POST","/api/auth/login","",json!({"phone":"+21612345678","role":"manager","password":"wrong"})).unwrap_err().0,401);}
 assert_eq!(f.request("POST","/api/auth/login","",json!({"phone":"+21612345678","role":"manager","password":"wrong"})).unwrap_err().0,429);
}
#[test]
fn disabled_account_and_cross_store_data_are_blocked(){
 let f=Fixture::new();let first=f.owner("+21612345678");let second=f.owner("+21687654321");
 let one=first["token"].as_str().unwrap();let two=second["token"].as_str().unwrap();
 let product=f.request("POST","/api/products",one,json!({"name":"Private product","selling_price":"2.500","cost_price":"1.000","initial_quantity":5})).unwrap();
 assert_eq!(f.request("GET","/api/products",two,json!({})).unwrap()["total"],0);
 assert_eq!(f.request("PATCH",&format!("/api/products/{}",product["id"].as_str().unwrap()),two,json!({})).unwrap_err().0,404);
 let db=db::connect(&f.config).unwrap();db.execute("UPDATE users SET is_active=0 WHERE id=?1",[first["user"]["id"].as_str().unwrap()]).unwrap();
 assert_eq!(f.request("GET","/api/products",one,json!({})).unwrap_err().0,401);
}
#[test]
fn password_change_invalidates_other_sessions(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let first=owner["token"].as_str().unwrap();
 let other=f.request("POST","/api/auth/login","",json!({"phone":"+21612345678","role":"manager","password":"test-password-123456"})).unwrap();
 f.request("POST","/api/auth/password",first,json!({"current_password":"test-password-123456","password":"new-strong-password-123"})).unwrap();
 assert_eq!(f.request("GET","/api/products",other["token"].as_str().unwrap(),json!({})).unwrap_err().0,401);
 f.request("GET","/api/products",first,json!({})).unwrap();
}
fn create_product(f:&Fixture,token:&str,barcode:&str,quantity:i64,cost:&str)->String{
 f.request("POST","/api/products",token,json!({"name":"Test product","barcode":barcode,"selling_price":"5.000","cost_price":cost,"initial_quantity":quantity,"min_stock_alert":2})).unwrap()["id"].as_str().unwrap().into()
}
#[test]
fn catalog_barcodes_are_unique_per_active_store_and_can_be_empty(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();
 create_product(&f,token,"12345",1,"2.000");
 let duplicate=f.request("POST","/api/products",token,json!({"name":"Duplicate","barcode":"12345","selling_price":"2.000","cost_price":"1.000","initial_quantity":1}));
 assert_eq!(duplicate.unwrap_err().0,409);
 create_product(&f,token,"",0,"0");create_product(&f,token,"",0,"0");
 let result=f.request("GET","/api/products",token,json!({})).unwrap();assert_eq!(result["total"],3);
 assert_eq!(result["products"].as_array().unwrap().iter().map(|p|p["current_stock"].as_i64().unwrap()).sum::<i64>(),1);
}
#[test]
fn restocking_and_damage_preserve_nonnegative_stock_and_audit(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"CODE",5,"2.000");
 f.request("POST","/api/stock",token,json!({"product_id":product,"quantity":3,"cost_price":"3.000"})).unwrap();
 let stock=f.request("GET","/api/stock",token,json!({})).unwrap();let batch=stock["batches"][0]["id"].as_str().unwrap();
 assert_eq!(f.request("POST","/api/stock/damage",token,json!({"batch_id":batch,"quantity":100,"notes":"Broken"})).unwrap_err().0,409);
 f.request("POST","/api/stock/damage",token,json!({"batch_id":batch,"quantity":1,"notes":"Broken"})).unwrap();
 let p=f.request("GET","/api/products",token,json!({})).unwrap();assert_eq!(p["products"][0]["current_stock"],7);
 assert_eq!(f.request("DELETE",&format!("/api/products/{product}"),token,json!({})).unwrap_err().0,409);
 let db=db::connect(&f.config).unwrap();assert_eq!(db::count(&db,"SELECT COUNT(*) FROM stock_movements WHERE movement_type='loss'",&[]).unwrap(),1);
}
#[test]
fn employees_cannot_mutate_catalog_or_stock(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"CODE",5,"2.000");
 f.request("POST","/api/employees",token,json!({"full_name":"Employee","phone":"+21622222222","password":"employee-password-123","daily_salary":"0"})).unwrap();
 let employee=f.request("POST","/api/auth/login","",json!({"role":"employee","phone":"+21622222222","password":"employee-password-123"})).unwrap();let token=employee["token"].as_str().unwrap();
 assert_eq!(f.request("POST","/api/stock",token,json!({"product_id":product,"quantity":1,"cost_price":"2"})).unwrap_err().0,403);
 assert_eq!(f.request("GET","/api/employees",token,json!({})).unwrap_err().0,403);
 f.request("GET","/api/products",token,json!({})).unwrap();
}
