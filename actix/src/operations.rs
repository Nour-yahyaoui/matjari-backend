use crate::{*,api,auth::{self,Actor},db,inventory};
use rusqlite::{Connection,params};

pub fn lists(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 a.manager()?;let(limit,offset,search)=api::pagination(i)?;
 let (name,sql,count)=match i.path.as_str(){
  "/api/employees"=>("employees","SELECT id,full_name,phone,is_active,daily_salary,created_at FROM users WHERE store_id=?1 AND role='employee' AND (full_name LIKE '%'||?2||'%' OR phone LIKE '%'||?2||'%') ORDER BY created_at DESC,rowid DESC LIMIT ?3 OFFSET ?4","SELECT COUNT(*) FROM users WHERE store_id=?1 AND role='employee' AND (full_name LIKE '%'||?2||'%' OR phone LIKE '%'||?2||'%')"),
  "/api/clients"=>("clients","SELECT * FROM clients WHERE store_id=?1 AND (full_name LIKE '%'||?2||'%' OR phone LIKE '%'||?2||'%') ORDER BY created_at DESC,rowid DESC LIMIT ?3 OFFSET ?4","SELECT COUNT(*) FROM clients WHERE store_id=?1 AND (full_name LIKE '%'||?2||'%' OR phone LIKE '%'||?2||'%')"),
  "/api/debts"=>("debts","SELECT *,total_amount-paid_amount remaining_amount FROM debts WHERE store_id=?1 AND (customer_name LIKE '%'||?2||'%' OR customer_phone LIKE '%'||?2||'%') ORDER BY created_at DESC,rowid DESC LIMIT ?3 OFFSET ?4","SELECT COUNT(*) FROM debts WHERE store_id=?1 AND (customer_name LIKE '%'||?2||'%' OR customer_phone LIKE '%'||?2||'%')"),
  "/api/stores"=>{
   let stores=db::rows(db,"SELECT * FROM stores WHERE owner_id=?1 ORDER BY created_at,id",&[&a.id])?;
   return Ok(json!({"success":true,"total":stores.len(),"stores":stores}));
  },
  "/api/audit"=>{
   let rows=db::rows(db,"SELECT l.*,u.full_name FROM audit_logs l JOIN users u ON u.id=l.user_id WHERE l.store_id=?1 ORDER BY l.created_at DESC,l.rowid DESC LIMIT ?2 OFFSET ?3",&[&a.store,&limit,&offset])?;
   return Ok(json!({"success":true,"audit":rows,"total":db::count(db,"SELECT COUNT(*) FROM audit_logs WHERE store_id=?1",&[&a.store])?}));
  },_=>return Err(missing())
 };
 let rows=db::rows(db,sql,&[&a.store,&search,&limit,&offset])?;let total=db::count(db,count,&[&a.store,&search])?;
 let mut response=json!({"success":true,"total":total});response[name]=json!(rows);Ok(response)
}
pub fn create(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 a.manager()?;let b=&i.body;let record=id();
 match i.path.as_str(){
  "/api/employees"=>{
   let name=text(b,"full_name",2,150)?;let phone=auth::phone(b,"phone")?;let hash=auth::password(b)?;let salary=money(b,"daily_salary",true)?;
   db.execute("INSERT INTO users(id,store_id,full_name,phone,password_hash,role,daily_salary) VALUES(?1,?2,?3,?4,?5,'employee',?6)",params![record,a.store,name,phone,hash,salary])?;
  },
  "/api/clients"=>{
   let name=text(b,"full_name",2,150)?;let phone=auth::phone(b,"phone")?;let address=optional(b,"address",500)?;
   db.execute("INSERT INTO clients(id,store_id,full_name,phone,address) VALUES(?1,?2,?3,?4,?5)",params![record,a.store,name,phone,address])?;
  },
  "/api/debts"=>{
   let name=text(b,"customer_name",2,150)?;let phone=optional(b,"customer_phone",30)?;let amount=money(b,"total_amount",false)?;let due=optional(b,"due_date",10)?;if !due.is_empty(){validate_date(db,&due)?;}
   let notes=optional(b,"notes",1000)?;
   db.execute("INSERT INTO debts(id,store_id,customer_name,customer_phone,total_amount,due_date,notes) VALUES(?1,?2,?3,?4,?5,NULLIF(?6,''),?7)",params![record,a.store,name,phone,amount,due,notes])?;
  },
  "/api/stores"=>{
   let name=text(b,"name",2,200)?;let phone=auth::phone(b,"phone")?;let address=optional(b,"address",500)?;
   db.execute("INSERT INTO stores(id,owner_id,name,store_code,phone,address) VALUES(?1,?2,?3,?4,?5,?6)",params![record,a.id,name,id()[..8].to_uppercase(),phone,address])?;
  },_=>return Err(missing())
 }
 db::audit(db,a,&format!("{}.create",i.path.trim_start_matches("/api/")),&record)?;Ok(json!({"success":true,"id":record}))
}
pub fn update(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let b=&i.body;
 if i.path=="/api/auth/password" {
  if i.method!="POST"{return Err(Error(405,"Method not allowed".into()));}
  use argon2::{Argon2,PasswordHash,PasswordVerifier};
  let old=b.get("current_password").and_then(Value::as_str).filter(|s|!s.is_empty()&&s.len()<=128).ok_or_else(||bad("Invalid current password"))?;let row=db::one(db,"SELECT password_hash FROM users WHERE id=?1",&[&a.id])?;
  let hash=PasswordHash::new(row["password_hash"].as_str().unwrap()).map_err(|_|Error(500,"Invalid stored password".into()))?;
  if Argon2::default().verify_password(old.as_bytes(),&hash).is_err(){return Err(Error(401,"Current password is incorrect".into()));}
  let new=auth::password(b)?;
  db.execute("UPDATE users SET password_hash=?1 WHERE id=?2",params![new,a.id])?;
  db.execute("DELETE FROM sessions WHERE user_id=?1 AND token_hash<>?2",params![a.id,a.token_hash])?;
  db::audit(db,a,"password.change",&a.id)?;return Ok(json!({"success":true}));
 }
 a.manager()?;let record=api::path_id(i,3)?;
 if i.path.starts_with("/api/employees/"){
  if i.path.split('/').count()!=4{return Err(missing());}
  db::one(db,"SELECT id FROM users WHERE id=?1 AND store_id=?2 AND role='employee'",&[&record,&a.store])?;
  if i.method=="DELETE"{
   db.execute("UPDATE users SET is_active=0 WHERE id=?1 AND store_id=?2",params![record,a.store])?;
   db.execute("DELETE FROM sessions WHERE user_id=?1",[record])?;
  }else if i.method=="PATCH"{
   if let Some(active)=b.get("is_active"){
    let active=active.as_bool().ok_or_else(||bad("is_active must be boolean"))?;
    db.execute("UPDATE users SET is_active=?1 WHERE id=?2 AND store_id=?3",params![active,record,a.store])?;
    if !active{db.execute("DELETE FROM sessions WHERE user_id=?1",[record])?;}
   }else{
    let name=text(b,"full_name",2,150)?;let salary=money(b,"daily_salary",true)?;
    db.execute("UPDATE users SET full_name=?1,daily_salary=?2 WHERE id=?3 AND store_id=?4",params![name,salary,record,a.store])?;
    if b.get("password").is_some(){let hash=auth::password(b)?;db.execute("UPDATE users SET password_hash=?1 WHERE id=?2",params![hash,record])?;db.execute("DELETE FROM sessions WHERE user_id=?1",[record])?;}
   }
  }else{return Err(Error(405,"Method not allowed".into()));}
 }else if i.path.starts_with("/api/debts/"){
  let debt=db::one(db,"SELECT * FROM debts WHERE id=?1 AND store_id=?2",&[&record,&a.store])?;
  if i.path.ends_with("/pay")&&i.method=="POST"{
   let amount=money(b,"amount",false)?;
   let remaining=debt["total_amount"].as_i64().unwrap()-debt["paid_amount"].as_i64().unwrap();
   if debt["status"]!="active"||amount>remaining{return Err(Error(409,"Payment exceeds the remaining debt or debt is closed".into()));}
   db.execute("INSERT INTO debt_payments(id,store_id,debt_id,user_id,amount) VALUES(?1,?2,?3,?4,?5)",params![id(),a.store,record,a.id,amount])?;
   db.execute("UPDATE debts SET paid_amount=paid_amount+?1,status=CASE WHEN paid_amount+?1=total_amount THEN 'paid' ELSE 'active' END WHERE id=?2 AND store_id=?3",params![amount,record,a.store])?;
  }else{return Err(Error(405,"Debts are immutable; record repayments through /pay".into()));}
 }else if i.path.starts_with("/api/stores/"){
  let parts:Vec<_>=i.path.split('/').collect();if !(parts.len()==4 || (parts.len()==5&&parts[4]=="switch")){return Err(missing());}
  db::one(db,"SELECT id FROM stores WHERE id=?1 AND owner_id=?2 AND is_active=1 AND (expires_at IS NULL OR expires_at>?3)",&[&record,&a.id,&now()])?;
  if i.path.ends_with("/switch")&&i.method=="POST"{
   db.execute("UPDATE sessions SET store_id=?1 WHERE token_hash=?2",params![record,a.token_hash])?;
   let mut next=a.clone();next.store=record.into();
   return Ok(json!({"success":true,"user":auth::profile(db,&next)?}));
  }else if i.method=="PATCH"&&record==a.store{
   let name=text(b,"name",2,200)?;let phone=auth::phone(b,"phone")?;let address=optional(b,"address",500)?;
   // The API retains this setting. The new frontend deliberately does not expose customer ordering.
   let enabled=b.get("orders_enabled").map(|v|v.as_bool().ok_or_else(||bad("Invalid orders_enabled"))).transpose()?;
   let fee=b.get("delivery_fee").map(|_|money(b,"delivery_fee",true)).transpose()?;
   db.execute("UPDATE stores SET name=?1,phone=?2,address=?3,orders_enabled=COALESCE(?4,orders_enabled),delivery_fee=COALESCE(?5,delivery_fee) WHERE id=?6 AND owner_id=?7",params![name,phone,address,enabled,fee,record,a.id])?;
  }else{return Err(Error(405,"Method not allowed".into()));}
 }else{return Err(missing());}
 db::audit(db,a,"record.update",record)?;Ok(json!({"success":true}))
}
pub fn validate_date(db:&Connection,s:&str)->Result<()> {
 if s.len()!=10 || s.as_bytes()[4]!=b'-'||s.as_bytes()[7]!=b'-'{return Err(bad("Use a YYYY-MM-DD date"));}
 let normalized:Option<String>=db.query_row("SELECT date(?1,'+0 days')",[s],|r|r.get(0))?;
 if normalized.as_deref()!=Some(s){return Err(bad("Invalid calendar date"));} Ok(())
}
pub fn reports(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 if i.path!="/api/dashboard/stats"{a.manager()?;}
 let today:String=db.query_row("SELECT date('now','+1 hour')",[],|r|r.get(0))?;
 let from=i.query.get("from").cloned().unwrap_or_else(||today.clone());let to=i.query.get("to").cloned().unwrap_or_else(||today.clone());
 validate_date(db,&from)?;validate_date(db,&to)?;
 if from>to{return Err(bad("Start date must precede end date"));}
 let staff=if a.role=="employee"{a.id.as_str()}else{""};
 let summary=db::one(db,"SELECT COUNT(*) sales_count,COALESCE(SUM(total_amount),0) revenue,COALESCE(SUM(total_cost),0) cost,COALESCE(SUM(total_amount-total_cost),0) gross_profit FROM sales WHERE store_id=?1 AND status='completed' AND (?2='' OR user_id=?2) AND date(created_at,'unixepoch','+1 hour') BETWEEN ?3 AND ?4",&[&a.store,&staff,&from,&to])?;
 let trend=db::rows(db,"SELECT date(created_at,'unixepoch','+1 hour') date,SUM(total_amount) revenue,COUNT(*) sales_count FROM sales WHERE store_id=?1 AND status='completed' AND (?2='' OR user_id=?2) AND created_at>=unixepoch('now','-7 days') GROUP BY date(created_at,'unixepoch','+1 hour') ORDER BY date",&[&a.store,&staff])?;
 let inventory=db::one(db,"SELECT COUNT(*) products,COALESCE(SUM(CASE WHEN COALESCE((SELECT SUM(current_quantity) FROM stock_batches b WHERE b.product_id=p.id AND b.store_id=p.store_id),0)<=p.min_stock_alert THEN 1 ELSE 0 END),0) low_stock FROM products p WHERE store_id=?1 AND is_archived=0",&[&a.store])?;
 let best=db::rows(db,"SELECT si.product_name,SUM(si.quantity) quantity,SUM(si.quantity*si.selling_price) revenue FROM sale_items si JOIN sales s ON s.id=si.sale_id AND s.store_id=si.store_id WHERE si.store_id=?1 AND s.status='completed' AND (?2='' OR s.user_id=?2) AND date(s.created_at,'unixepoch','+1 hour') BETWEEN ?3 AND ?4 GROUP BY si.product_id,si.product_name ORDER BY revenue DESC LIMIT 5",&[&a.store,&staff,&from,&to])?;
 let mut response=json!({"success":true,"summary":summary,"inventory":inventory,"trend":trend,"best_sellers":best,"from":from,"to":to});
 if a.role=="manager"{
  response["outstanding_debt"]=json!(db::count(db,"SELECT COALESCE(SUM(total_amount-paid_amount),0) FROM debts WHERE store_id=?1 AND status='active'",&[&a.store])?);
  response["losses"]=json!(db::count(db,"SELECT COALESCE(SUM(-quantity_change*cost_price),0) FROM stock_movements WHERE store_id=?1 AND movement_type='loss' AND date(created_at,'unixepoch','+1 hour') BETWEEN ?2 AND ?3",&[&a.store,&from,&to])?);
 }else{response["summary"].as_object_mut().unwrap().remove("cost");response["summary"].as_object_mut().unwrap().remove("gross_profit");}
 if i.path=="/api/dashboard/global"{
  response["stores"]=json!(db::rows(db,"SELECT st.id,st.name,(SELECT COALESCE(SUM(total_amount),0) FROM sales s WHERE s.store_id=st.id AND s.status='completed' AND date(s.created_at,'unixepoch','+1 hour') BETWEEN ?2 AND ?3) revenue FROM stores st WHERE owner_id=?1",&[&a.id,&from,&to])?);
 }
 Ok(response)
}

pub fn orders_read(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let(limit,offset,_)=api::pagination(i)?;
 let client=if a.role=="client"{a.id.as_str()}else{""};
 if i.path=="/api/orders"{
  let kind=i.query.get("order_type").map(String::as_str).unwrap_or("");if !["","flat","client"].contains(&kind){return Err(bad("Invalid order type"));}
  let orders=db::rows(db,"SELECT * FROM orders WHERE store_id=?1 AND (?2='' OR client_id=?2) AND (?3='' OR order_type=?3) ORDER BY created_at DESC,rowid DESC LIMIT ?4 OFFSET ?5",&[&a.store,&client,&kind,&limit,&offset])?;
  let total=db::count(db,"SELECT COUNT(*) FROM orders WHERE store_id=?1 AND (?2='' OR client_id=?2) AND (?3='' OR order_type=?3)",&[&a.store,&client,&kind])?;
  return Ok(json!({"success":true,"orders":orders,"total":total}));
 }
 if i.path.split('/').count()!=4{return Err(missing());}
 let order=api::path_id(i,3)?;
 let row=db::one(db,"SELECT * FROM orders WHERE id=?1 AND store_id=?2 AND (?3='' OR client_id=?3)",&[&order,&a.store,&client])?;
 let items=db::rows(db,"SELECT * FROM order_items WHERE order_id=?1 AND store_id=?2",&[&order,&a.store])?;
 let history=db::rows(db,"SELECT status,created_at FROM order_status_history WHERE order_id=?1 AND store_id=?2 ORDER BY created_at,rowid",&[&order,&a.store])?;
 Ok(json!({"success":true,"order":row,"items":items,"history":history}))
}
pub fn orders_write(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let b=&i.body;
 if (i.path=="/api/orders/flat"||i.path=="/api/orders")&&i.method=="POST"{
  let flat=i.path.ends_with("flat");
  if flat{a.staff()?;}else{
   if a.role!="client"{return Err(denied());}
   let enabled=db::count(db,"SELECT orders_enabled FROM stores WHERE id=?1",&[&a.store])?;
   if enabled!=1{return Err(Error(403,"This store is not accepting customer orders".into()));}
  }
  let customer=text(b,"customer_name",2,150)?;let phone=auth::phone(b,"customer_phone")?;let address=optional(b,"customer_address",500)?;let notes=optional(b,"notes",1000)?;
  let fee=if flat{b.get("delivery_fee").map(|_|money(b,"delivery_fee",true)).transpose()?.unwrap_or(0)}else{db::count(db,"SELECT delivery_fee FROM stores WHERE id=?1",&[&a.store])?};
  let items=b.get("items").and_then(Value::as_array).filter(|v|!v.is_empty()&&v.len()<=100).ok_or_else(||bad("Add 1–100 order items"))?;
  let order=id();let mut total=fee;
  db.execute("INSERT INTO orders(id,store_id,client_id,created_by,order_type,customer_name,customer_phone,customer_address,notes,delivery_fee) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",params![order,a.store,if a.role=="client"{Some(a.id.as_str())}else{None},a.id,if flat{"flat"}else{"client"},customer,phone,address,notes,fee])?;
  let mut seen=std::collections::HashSet::new();
  for item in items{
   let product=text(item,"product_id",36,36)?;if !seen.insert(product){return Err(bad("Duplicate order product"));}
   let p=db::one(db,"SELECT name,selling_price FROM products WHERE id=?1 AND store_id=?2 AND is_archived=0",&[&product,&a.store])?;
   let qty=integer(item,"quantity",1,1_000_000)?;
   let price=if flat{item.get("unit_price").map(|_|money(item,"unit_price",false)).transpose()?.unwrap_or(p["selling_price"].as_i64().unwrap())}else{p["selling_price"].as_i64().unwrap()};
   total=total.checked_add(qty.checked_mul(price).ok_or_else(||bad("Order is too large"))?).ok_or_else(||bad("Order is too large"))?;
   if total>999_999_999{return Err(bad("Order exceeds maximum amount"));}
   db.execute("INSERT INTO order_items(id,store_id,order_id,product_id,product_name,quantity,unit_price) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![id(),a.store,order,product,p["name"].as_str().unwrap(),qty,price])?;
  }
  db.execute("UPDATE orders SET total_amount=?1 WHERE id=?2 AND store_id=?3",params![total,order,a.store])?;
  order_history(db,a,&order,"pending")?;db::audit(db,a,"order.create",&order)?;
  return Ok(json!({"success":true,"id":order,"total_amount":total}));
 }
 let order=api::path_id(i,3)?;
 let row=db::one(db,"SELECT * FROM orders WHERE id=?1 AND store_id=?2",&[&order,&a.store])?;
 if a.role=="client"&&row["client_id"]!=a.id{return Err(missing());}
 let status=row["status"].as_str().unwrap();
 if i.path.ends_with("/price")&&i.method=="PATCH"{
  a.staff()?;if status!="pending"{return Err(Error(409,"Only pending orders can be repriced".into()));}
  let items=b.get("items").and_then(Value::as_array).filter(|v|!v.is_empty()&&v.len()<=100).ok_or_else(||bad("Invalid price items"))?;
  for item in items{
   let item_id=text(item,"id",36,36)?;let price=money(item,"unit_price",false)?;
   if db.execute("UPDATE order_items SET unit_price=?1 WHERE id=?2 AND order_id=?3 AND store_id=?4",params![price,item_id,order,a.store])?!=1{return Err(missing());}
  }
  let total=db::count(db,"SELECT COALESCE(SUM(quantity*unit_price),0) FROM order_items WHERE order_id=?1 AND store_id=?2",&[&order,&a.store])?+row["delivery_fee"].as_i64().unwrap();
  if total>999_999_999{return Err(bad("Order exceeds maximum amount"));}
  db.execute("UPDATE orders SET total_amount=?1 WHERE id=?2 AND store_id=?3",params![total,order,a.store])?;
 }else if (i.path.ends_with("/status")&&i.method=="PATCH")||(i.path.ends_with("/confirm")&&i.method=="POST")||(i.path.ends_with("/cancel")&&i.method=="POST")||(i.path.ends_with("/deliver")&&i.method=="POST"){
  let next=if i.path.ends_with("/confirm"){"confirmed"}else if i.path.ends_with("/cancel"){"cancelled"}else if i.path.ends_with("/deliver"){"delivered"}else{text(b,"status",1,20)?};
  if a.role=="client" {
   if next!="cancelled"||status!="pending"{return Err(denied());}
  }else{a.staff()?;}
  let valid=matches!((status,next),("pending","confirmed")|("pending","cancelled")|("confirmed","delivered")|("confirmed","cancelled"));
  if !valid{return Err(Error(409,"Invalid order status transition".into()));}
  if next=="delivered"{
   let items=db::rows(db,"SELECT product_id,quantity,unit_price FROM order_items WHERE order_id=?1 AND store_id=?2",&[&order,&a.store])?;
   let sale_items:Vec<Value>=items.iter().map(|r|json!({"product_id":r["product_id"],"quantity":r["quantity"],"selling_price":decimal(r["unit_price"].as_i64().unwrap())})).collect();
   let result=inventory::sell(db,a,&json!({"items":sale_items,"payment_method":"cash","customer_name":row["customer_name"],"delivery_fee":decimal(row["delivery_fee"].as_i64().unwrap())}))?;
   db.execute("UPDATE orders SET sale_id=?1,payment_status='paid' WHERE id=?2 AND store_id=?3",params![result["id"].as_str().unwrap(),order,a.store])?;
  }
  db.execute("UPDATE orders SET status=?1 WHERE id=?2 AND store_id=?3",params![next,order,a.store])?;order_history(db,a,order,next)?;
 }else{return Err(Error(405,"Method not allowed".into()));}
 db::audit(db,a,"order.update",order)?;Ok(json!({"success":true}))
}
fn order_history(db:&Connection,a:&Actor,order:&str,status:&str)->Result<()>{
 db.execute("INSERT INTO order_status_history(id,store_id,order_id,user_id,status) VALUES(?1,?2,?3,?4,?5)",params![id(),a.store,order,a.id,status])?;Ok(())
}
pub fn decimal(n:i64)->String{format!("{}.{:03}",n/1000,n%1000)}
pub fn admin(db:&mut Connection,config:&Config,i:&Input)->Result<Value>{
 auth::limit(db,&format!("admin:{}",i.peer),20)?;
 let expected=config.admin_key.as_ref().ok_or_else(missing)?;
 let left=auth::digest(expected);let right=auth::digest(&i.admin);
 if left.bytes().zip(right.bytes()).fold(0u8,|d,(a,b)|d|(a^b))!=0{return Err(denied());}
 if i.path=="/api/admin/stores"&&i.method=="GET"{
  let(limit,offset,_)=api::pagination(i)?;
  return Ok(json!({"success":true,"stores":db::rows(db,"SELECT * FROM stores ORDER BY created_at DESC LIMIT ?1 OFFSET ?2",&[&limit,&offset])?}));
 }
 let tx=db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
 if i.path.starts_with("/api/admin/stores/")&&i.method=="PATCH"{
  let record=api::path_id(i,4)?;let b=&i.body;
  db::one(&tx,"SELECT id FROM stores WHERE id=?1",&[&record])?;
  let active=b.get("is_active").and_then(Value::as_bool).ok_or_else(||bad("is_active is required"))?;
  let expiry=match b.get("expires_at"){None|Some(Value::Null)=>None,Some(v)=>Some(v.as_i64().filter(|n|*n>0).ok_or_else(||bad("Invalid expiry timestamp"))?)};
  let plan=text(b,"plan_type",1,20)?;if !["standalone","trial","basic","premium","enterprise"].contains(&plan){return Err(bad("Invalid plan"));}
  tx.execute("UPDATE stores SET is_active=?1,expires_at=?2,plan_type=?3 WHERE id=?4",params![active,expiry,plan,record])?;
 }else if i.path.starts_with("/api/admin/users/")&&i.path.ends_with("/reset-password")&&i.method=="POST"{
  let user=api::path_id(i,4)?;let hash=auth::password(&i.body)?;
  if tx.execute("UPDATE users SET password_hash=?1 WHERE id=?2",params![hash,user])?!=1{return Err(missing());}
  tx.execute("DELETE FROM sessions WHERE user_id=?1",[user])?;
 }else{return Err(missing());}
 tx.commit()?;Ok(json!({"success":true}))
}
