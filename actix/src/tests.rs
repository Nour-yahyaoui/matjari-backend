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
fn cart(product:&str,quantity:i64)->Value{json!({"items":[{"product_id":product,"quantity":quantity}],"payment_method":"cash"})}
#[test]
fn checkout_is_fifo_exact_and_idempotent(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"CODE",2,"1.000");
 f.request("POST","/api/stock",token,json!({"product_id":product,"quantity":3,"cost_price":"2.000"})).unwrap();
 let key=id();let body=cart(&product,4);let first=f.keyed("POST","/api/sales",token,body.clone(),&key).unwrap();
 let replay=f.keyed("POST","/api/sales",token,body,&key).unwrap();assert_eq!(first,replay);assert_eq!(first["total_amount"],20000);
 let db=db::connect(&f.config).unwrap();assert_eq!(db::count(&db,"SELECT total_cost FROM sales",&[]).unwrap(),6000);
 assert_eq!(db::count(&db,"SELECT COUNT(*) FROM sales",&[]).unwrap(),1);
 assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),1);
 assert_eq!(f.keyed("POST","/api/sales",token,cart(&product,1),&key).unwrap_err().0,409);
 assert_eq!(f.request("POST","/api/sales",token,cart(&product,2)).unwrap_err().0,409);
 assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),1);
 f.request("DELETE",&format!("/api/sales/{}",first["id"].as_str().unwrap()),token,json!({})).unwrap();
 assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),5);
 assert_eq!(f.request("DELETE",&format!("/api/sales/{}",first["id"].as_str().unwrap()),token,json!({})).unwrap_err().0,409);
}
#[test]
fn cart_failure_rolls_back_every_product(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let one=create_product(&f,token,"ONE",5,"1");let two=create_product(&f,token,"TWO",0,"1");
 let result=f.request("POST","/api/sales",token,json!({"items":[{"product_id":one,"quantity":2},{"product_id":two,"quantity":1}],"payment_method":"cash"}));assert_eq!(result.unwrap_err().0,409);
 let db=db::connect(&f.config).unwrap();assert_eq!(db::count(&db,"SELECT COUNT(*) FROM sales",&[]).unwrap(),0);assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),5);
}
#[test]
fn concurrent_checkouts_cannot_oversell(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap().to_string();let product=create_product(&f,&token,"ONE",5,"1");
 let mut handles=Vec::new();
 for _ in 0..2{let config=f.config.clone();let token=token.clone();let product=product.clone();handles.push(std::thread::spawn(move||api::dispatch(&config,Input{method:"POST".into(),path:"/api/sales".into(),query:HashMap::new(),body:cart(&product,4),token,key:id(),peer:"test".into(),admin:String::new()})));}
 let successes=handles.into_iter().map(|h|h.join().unwrap()).filter(Result::is_ok).count();assert_eq!(successes,1);
 let db=db::connect(&f.config).unwrap();assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),1);
}
#[test]
fn debt_payments_are_bounded_and_paid_sales_cannot_be_voided(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"ONE",5,"1");
 let mut body=cart(&product,1);body["payment_method"]=json!("debt");body["customer_name"]=json!("Customer");let sale=f.request("POST","/api/sales",token,body).unwrap();
 let debts=f.request("GET","/api/debts",token,json!({})).unwrap();let debt=debts["debts"][0]["id"].as_str().unwrap();let path=format!("/api/debts/{debt}/pay");
 assert_eq!(f.request("POST",&path,token,json!({"amount":"5.001"})).unwrap_err().0,409);
 let key=id();f.keyed("POST",&path,token,json!({"amount":"2.000"}),&key).unwrap();f.keyed("POST",&path,token,json!({"amount":"2.000"}),&key).unwrap();
 assert_eq!(f.request("DELETE",&format!("/api/sales/{}",sale["id"].as_str().unwrap()),token,json!({})).unwrap_err().0,409);
 f.request("POST",&path,token,json!({"amount":"3.000"})).unwrap();
 let debts=f.request("GET","/api/debts",token,json!({})).unwrap();assert_eq!(debts["debts"][0]["remaining_amount"],0);assert_eq!(debts["debts"][0]["status"],"paid");
}
#[test]
fn flat_orders_deduct_stock_only_on_delivery(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"ONE",5,"1");
 let order=f.request("POST","/api/orders/flat",token,json!({"customer_name":"Customer","customer_phone":"+21622222222","items":[{"product_id":product,"quantity":2}],"delivery_fee":"1.500"})).unwrap();let order_id=order["id"].as_str().unwrap();assert_eq!(order["total_amount"],11500);
 let db=db::connect(&f.config).unwrap();assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),5);
 assert_eq!(f.request("PATCH",&format!("/api/orders/{order_id}/status"),token,json!({"status":"delivered"})).unwrap_err().0,409);
 f.request("PATCH",&format!("/api/orders/{order_id}/status"),token,json!({"status":"confirmed"})).unwrap();
 let key=id();let path=format!("/api/orders/{order_id}/status");f.keyed("PATCH",&path,token,json!({"status":"delivered"}),&key).unwrap();f.keyed("PATCH",&path,token,json!({"status":"delivered"}),&key).unwrap();
 assert_eq!(db::count(&db,"SELECT SUM(current_quantity) FROM stock_batches",&[]).unwrap(),3);assert_eq!(db::count(&db,"SELECT total_amount FROM sales",&[]).unwrap(),11500);
 assert_eq!(f.request("PATCH",&path,token,json!({"status":"cancelled"})).unwrap_err().0,409);
}
#[test]
fn customer_orders_exist_in_backend_but_are_disabled_by_default(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"ONE",5,"1");
 let code=owner["user"]["store_code"].as_str().unwrap();let store=owner["user"]["store_id"].as_str().unwrap();
 let body=json!({"full_name":"Customer","phone":"+21622222222","password":"customer-password-123","store_code":code});
 assert_eq!(f.request("POST","/api/auth/client/register","",body.clone()).unwrap_err().0,404);
 f.request("PATCH",&format!("/api/stores/{store}"),token,json!({"name":"Test store","phone":"+21612345678","orders_enabled":true})).unwrap();
 let client=f.request("POST","/api/auth/client/register","",body).unwrap();let client=client["token"].as_str().unwrap();
 let products=f.request("GET","/api/products",client,json!({})).unwrap();assert!(products["products"][0].get("latest_cost_price").is_none());
 let order_body=json!({"customer_name":"Customer","customer_phone":"+21622222222","items":[{"product_id":product,"quantity":1,"unit_price":"0.001"}]});
 assert_eq!(f.request("POST","/api/orders/flat",client,order_body.clone()).unwrap_err().0,403);
 let order=f.request("POST","/api/orders",client,order_body).unwrap();assert_eq!(order["total_amount"],5000);
 assert_eq!(f.request("GET","/api/sales",client,json!({})).unwrap_err().0,403);
}
#[test]
fn store_switching_changes_the_active_tenant_not_ownership(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();create_product(&f,token,"ONE",5,"1");
 let store=f.request("POST","/api/stores",token,json!({"name":"Second store","phone":"+21612345678"})).unwrap();
 let result=f.request("POST",&format!("/api/stores/{}/switch",store["id"].as_str().unwrap()),token,json!({})).unwrap();assert_eq!(result["user"]["store_name"],"Second store");
 assert_eq!(f.request("GET","/api/products",token,json!({})).unwrap()["total"],0);
 let other=f.owner("+21687654321");let other_store=other["user"]["store_id"].as_str().unwrap();
 assert_eq!(f.request("POST",&format!("/api/stores/{other_store}/switch"),token,json!({})).unwrap_err().0,404);
}
#[test]
fn reports_and_dates_are_validated(){
 let f=Fixture::new();let owner=f.owner("+21612345678");let token=owner["token"].as_str().unwrap();let product=create_product(&f,token,"ONE",5,"1");f.request("POST","/api/sales",token,cart(&product,1)).unwrap();
 let report=f.request("GET","/api/reports/daily",token,json!({})).unwrap();assert_eq!(report["summary"]["revenue"],5000);assert_eq!(report["summary"]["gross_profit"],4000);
 let db=db::connect(&f.config).unwrap();assert!(operations::validate_date(&db,"2026-02-30").is_err());assert!(operations::validate_date(&db,"2026-10-19").is_ok());
}
