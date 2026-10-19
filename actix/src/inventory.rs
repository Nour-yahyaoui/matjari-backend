use crate::{*,api,auth::Actor,db};
use rusqlite::{Connection,params};
use std::collections::BTreeMap;

const PRODUCT_SELECT:&str="SELECT p.*,COALESCE((SELECT SUM(b.current_quantity) FROM stock_batches b WHERE b.product_id=p.id AND b.store_id=p.store_id),0) current_stock,COALESCE((SELECT cost_price FROM stock_batches b WHERE b.product_id=p.id AND b.store_id=p.store_id ORDER BY b.created_at DESC,b.rowid DESC LIMIT 1),0) latest_cost_price FROM products p";
pub fn products(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let(limit,offset,search)=api::pagination(i)?;
 let filter=" WHERE p.store_id=?1 AND p.is_archived=0 AND (p.name LIKE '%'||?2||'%' OR p.barcode=?2 OR p.category LIKE '%'||?2||'%')";
 let list=db::rows(db,&format!("{PRODUCT_SELECT}{filter} ORDER BY p.created_at DESC,p.id LIMIT ?3 OFFSET ?4"),&[&a.store,&search,&limit,&offset])?;
 let total=db::count(db,&format!("SELECT COUNT(*) FROM products p{filter}"),&[&a.store,&search])?;
 Ok(json!({"success":true,"products":list,"total":total}))
}
pub fn create_product(db:&Connection,a:&Actor,b:&Value)->Result<Value>{
 a.manager()?;
 let name=text(b,"name",2,200)?;let barcode=optional(b,"barcode",100)?;let category=optional(b,"category",100)?;
 let price=money(b,"selling_price",false)?;let cost=money(b,"cost_price",true)?;let quantity=integer(b,"initial_quantity",0,1_000_000)?;
 let min=b.get("min_stock_alert").map(|_|integer(b,"min_stock_alert",0,1_000_000)).transpose()?.unwrap_or(5);
 let product=id();
 db.execute("INSERT INTO products(id,store_id,name,barcode,category,selling_price,min_stock_alert) VALUES(?1,?2,?3,NULLIF(?4,''),?5,?6,?7)",params![product,a.store,name,barcode,category,price,min])?;
 if quantity>0{intake(db,a,&product,quantity,cost,"")?;}
 db::audit(db,a,"product.create",&product)?;
 Ok(json!({"success":true,"id":product}))
}
pub fn update_product(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 a.manager()?;if i.path.split('/').count()!=4{return Err(missing());}let product=api::path_id(i,3)?;
 db::one(db,"SELECT id FROM products WHERE id=?1 AND store_id=?2 AND is_archived=0",&[&product,&a.store])?;
 if i.method=="DELETE"{
  // Keep history and batches. Never strand sellable stock in an archived product.
  if db::count(db,"SELECT COALESCE(SUM(current_quantity),0) FROM stock_batches WHERE product_id=?1 AND store_id=?2",&[&product,&a.store])?>0{return Err(Error(409,"Sell or record removal of remaining stock before archiving".into()));}
  db.execute("UPDATE products SET is_archived=1 WHERE id=?1 AND store_id=?2",params![product,a.store])?;
 }else if i.method=="PUT"||i.method=="PATCH"{
  let b=&i.body;let name=text(b,"name",2,200)?;let barcode=optional(b,"barcode",100)?;let category=optional(b,"category",100)?;let price=money(b,"selling_price",false)?;let min=integer(b,"min_stock_alert",0,1_000_000)?;
  db.execute("UPDATE products SET name=?1,barcode=NULLIF(?2,''),category=?3,selling_price=?4,min_stock_alert=?5 WHERE id=?6 AND store_id=?7",params![name,barcode,category,price,min,product,a.store])?;
 }else{return Err(Error(405,"Method not allowed".into()));}
 db::audit(db,a,"product.update",product)?;Ok(json!({"success":true}))
}
pub fn intake(db:&Connection,a:&Actor,product:&str,quantity:i64,cost:i64,supplier:&str)->Result<()> {
 let batch=id();
 db.execute("INSERT INTO stock_batches(id,store_id,product_id,cost_price,initial_quantity,current_quantity,supplier) VALUES(?1,?2,?3,?4,?5,?5,?6)",params![batch,a.store,product,cost,quantity,supplier])?;
 movement(db,a,product,&batch,"restock",quantity,cost,None,"")?;Ok(())
}
#[allow(clippy::too_many_arguments)]
fn movement(db:&Connection,a:&Actor,product:&str,batch:&str,kind:&str,qty:i64,cost:i64,reference:Option<&str>,notes:&str)->Result<()> {
 db.execute("INSERT INTO stock_movements(id,store_id,product_id,batch_id,user_id,movement_type,quantity_change,cost_price,reference_id,notes) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",params![id(),a.store,product,batch,a.id,kind,qty,cost,reference,notes])?;Ok(())
}
pub fn restock(db:&Connection,a:&Actor,b:&Value)->Result<Value>{
 a.manager()?;let product=text(b,"product_id",36,36)?;let quantity=integer(b,"quantity",1,1_000_000)?;let cost=money(b,"cost_price",true)?;let supplier=optional(b,"supplier",150)?;
 db::one(db,"SELECT id FROM products WHERE id=?1 AND store_id=?2 AND is_archived=0",&[&product,&a.store])?;
 intake(db,a,product,quantity,cost,&supplier)?;db::audit(db,a,"stock.restock",product)?;Ok(json!({"success":true}))
}
pub fn stock_read(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let(limit,offset,search)=api::pagination(i)?;
 if i.path=="/api/stock" {
  let batches=db::rows(db,"SELECT b.*,p.name product_name,p.barcode FROM stock_batches b JOIN products p ON p.id=b.product_id AND p.store_id=b.store_id WHERE b.store_id=?1 AND b.current_quantity>0 AND (p.name LIKE '%'||?4||'%' OR p.barcode=?4) ORDER BY b.created_at DESC,b.rowid DESC LIMIT ?2 OFFSET ?3",&[&a.store,&limit,&offset,&search])?;
  let total=db::count(db,"SELECT COUNT(*) FROM stock_batches b JOIN products p ON p.id=b.product_id AND p.store_id=b.store_id WHERE b.store_id=?1 AND b.current_quantity>0 AND (p.name LIKE '%'||?2||'%' OR p.barcode=?2)",&[&a.store,&search])?;
  return Ok(json!({"success":true,"batches":batches,"total":total}));
 }
 let kind=if i.path.ends_with("damage-list"){"loss"}else{""};
 let rows=db::rows(db,"SELECT m.*,p.name product_name,u.full_name employee_name FROM stock_movements m JOIN products p ON p.id=m.product_id AND p.store_id=m.store_id JOIN users u ON u.id=m.user_id WHERE m.store_id=?1 AND (?2='' OR m.movement_type=?2) ORDER BY m.created_at DESC,m.rowid DESC LIMIT ?3 OFFSET ?4",&[&a.store,&kind,&limit,&offset])?;
 let total=db::count(db,"SELECT COUNT(*) FROM stock_movements WHERE store_id=?1 AND (?2='' OR movement_type=?2)",&[&a.store,&kind])?;
 Ok(json!({"success":true,"movements":rows,"total":total}))
}
pub fn damage(db:&Connection,a:&Actor,b:&Value)->Result<Value>{
 a.manager()?;let batch=text(b,"batch_id",36,36)?;let quantity=integer(b,"quantity",1,1_000_000)?;let notes=text(b,"notes",2,500)?;
 let row=db::one(db,"SELECT * FROM stock_batches WHERE id=?1 AND store_id=?2",&[&batch,&a.store])?;
 if row["current_quantity"].as_i64().unwrap_or(0)<quantity{return Err(Error(409,"Not enough stock in this batch".into()));}
 db.execute("UPDATE stock_batches SET current_quantity=current_quantity-?1 WHERE id=?2 AND store_id=?3",params![quantity,batch,a.store])?;
 movement(db,a,row["product_id"].as_str().unwrap(),batch,"loss",-quantity,row["cost_price"].as_i64().unwrap(),None,notes)?;
 db::audit(db,a,"stock.damage",batch)?;Ok(json!({"success":true}))
}
struct Allocation { product:String,name:String,batch:String,quantity:i64,price:i64,cost:i64 }
pub fn sell(db:&Connection,a:&Actor,b:&Value)->Result<Value>{
 let items=b.get("items").and_then(Value::as_array).filter(|s|!s.is_empty()&&s.len()<=100).ok_or_else(||bad("Add between 1 and 100 items"))?;
 let method=text(b,"payment_method",1,10)?;if !["cash","card","debt"].contains(&method){return Err(bad("Invalid payment method"));}
 let customer=optional(b,"customer_name",150)?;
 if method=="debt"&&customer.chars().count()<2{return Err(bad("Customer name is required for a debt sale"));}
 let mut requested=BTreeMap::<String,(i64,Option<i64>)>::new();
 for item in items{
  let product=text(item,"product_id",36,36)?.to_string();let qty=integer(item,"quantity",1,1_000_000)?;
  let price=item.get("selling_price").map(|_|money(item,"selling_price",false)).transpose()?;
  if requested.insert(product,(qty,price)).is_some(){return Err(bad("Combine duplicate products into one line"));}
 }
 let fee=b.get("delivery_fee").map(|_|money(b,"delivery_fee",true)).transpose()?.unwrap_or(0);
 let mut allocation=Vec::new();let mut total=fee;let mut total_cost=0i64;
 for(product,(quantity,override_price)) in requested{
  let p=db::one(db,"SELECT name,selling_price FROM products WHERE id=?1 AND store_id=?2 AND is_archived=0",&[&product,&a.store])?;
  let price=override_price.unwrap_or(p["selling_price"].as_i64().unwrap());
  total=total.checked_add(price.checked_mul(quantity).ok_or_else(||bad("Sale is too large"))?).ok_or_else(||bad("Sale is too large"))?;
  if total>999_999_999{return Err(bad("Sale exceeds maximum amount"));}
  let batches=db::rows(db,"SELECT id,current_quantity,cost_price FROM stock_batches WHERE store_id=?1 AND product_id=?2 AND current_quantity>0 ORDER BY created_at,rowid",&[&a.store,&product])?;
  let mut left=quantity;
  for batch in batches{
   if left==0{break;}let take=left.min(batch["current_quantity"].as_i64().unwrap());let cost=batch["cost_price"].as_i64().unwrap();
   total_cost=total_cost.checked_add(cost.checked_mul(take).ok_or_else(||bad("Sale cost overflow"))?).ok_or_else(||bad("Sale cost overflow"))?;
   allocation.push(Allocation{product:product.clone(),name:p["name"].as_str().unwrap().into(),batch:batch["id"].as_str().unwrap().into(),quantity:take,price,cost});left-=take;
  }
  if left>0{return Err(Error(409,format!("Insufficient stock for {}",p["name"].as_str().unwrap())));}
 }
 let sale=id();
 db.execute("INSERT INTO sales(id,store_id,user_id,total_amount,total_cost,payment_method,customer_name,delivery_fee) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",params![sale,a.store,a.id,total,total_cost,method,customer,fee])?;
 for item in allocation{
  let changed=db.execute("UPDATE stock_batches SET current_quantity=current_quantity-?1 WHERE id=?2 AND store_id=?3 AND current_quantity>=?1",params![item.quantity,item.batch,a.store])?;
  if changed!=1{return Err(Error(409,"Stock changed; refresh before retrying".into()));}
  db.execute("INSERT INTO sale_items(id,sale_id,store_id,product_id,batch_id,product_name,quantity,selling_price,cost_price) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",params![id(),sale,a.store,item.product,item.batch,item.name,item.quantity,item.price,item.cost])?;
  movement(db,a,&item.product,&item.batch,"sale",-item.quantity,item.cost,Some(&sale),"")?;
 }
 if method=="debt"{
  let phone=optional(b,"customer_phone",30)?;
  db.execute("INSERT INTO debts(id,store_id,sale_id,customer_name,customer_phone,total_amount) VALUES(?1,?2,?3,?4,?5,?6)",params![id(),a.store,sale,customer,phone,total])?;
 }
 db::audit(db,a,"sale.create",&sale)?;
 Ok(json!({"success":true,"id":sale,"total_amount":total}))
}
pub fn sales_read(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 let(limit,offset,_)=api::pagination(i)?;
 let staff=if a.role=="employee"{a.id.as_str()}else{""};
 let rows=db::rows(db,"SELECT s.*,u.full_name employee_name,(SELECT SUM(quantity) FROM sale_items WHERE sale_id=s.id AND store_id=s.store_id) quantity FROM sales s JOIN users u ON u.id=s.user_id WHERE s.store_id=?1 AND (?2='' OR s.user_id=?2) ORDER BY s.created_at DESC,s.rowid DESC LIMIT ?3 OFFSET ?4",&[&a.store,&staff,&limit,&offset])?;
 let total=db::count(db,"SELECT COUNT(*) FROM sales WHERE store_id=?1 AND (?2='' OR user_id=?2)",&[&a.store,&staff])?;
 Ok(json!({"success":true,"sales":rows,"total":total}))
}
pub fn sale_detail(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 if i.path.split('/').count()!=4{return Err(missing());}
 let sale=api::path_id(i,3)?;
 let row=db::one(db,"SELECT * FROM sales WHERE id=?1 AND store_id=?2",&[&sale,&a.store])?;
 if a.role=="employee"&&row["user_id"]!=a.id{return Err(denied());}
 let items=db::rows(db,"SELECT * FROM sale_items WHERE sale_id=?1 AND store_id=?2",&[&sale,&a.store])?;
 Ok(json!({"success":true,"sale":row,"items":items}))
}
pub fn void_sale(db:&Connection,a:&Actor,i:&Input)->Result<Value>{
 a.manager()?;
 if i.method!="DELETE"{return Err(Error(405,"Sales are immutable; void and record a corrected sale".into()));}
 if i.path.split('/').count()!=4{return Err(missing());}
 let sale=api::path_id(i,3)?;
 let row=db::one(db,"SELECT status FROM sales WHERE id=?1 AND store_id=?2",&[&sale,&a.store])?;
 if row["status"]!="completed"{return Err(Error(409,"Sale was already voided".into()));}
 let paid=db::count(db,"SELECT COALESCE(SUM(paid_amount),0) FROM debts WHERE sale_id=?1 AND store_id=?2",&[&sale,&a.store])?;
 if paid>0{return Err(Error(409,"Sale has debt repayments; reconcile these before voiding".into()));}
 let linked=db::count(db,"SELECT COUNT(*) FROM orders WHERE sale_id=?1 AND store_id=?2",&[&sale,&a.store])?;
 if linked>0{return Err(Error(409,"A delivered order sale cannot be voided here".into()));}
 let items=db::rows(db,"SELECT * FROM sale_items WHERE sale_id=?1 AND store_id=?2",&[&sale,&a.store])?;
 for item in items{
  let batch=item["batch_id"].as_str().unwrap();let quantity=item["quantity"].as_i64().unwrap();
  db.execute("UPDATE stock_batches SET current_quantity=current_quantity+?1 WHERE id=?2 AND store_id=?3",params![quantity,batch,a.store])?;
  movement(db,a,item["product_id"].as_str().unwrap(),batch,"return",quantity,item["cost_price"].as_i64().unwrap(),Some(sale),"Sale voided")?;
 }
 db.execute("UPDATE sales SET status='voided' WHERE id=?1 AND store_id=?2",params![sale,a.store])?;
 db.execute("UPDATE debts SET status='cancelled' WHERE sale_id=?1 AND store_id=?2",params![sale,a.store])?;
 db::audit(db,a,"sale.void",sale)?;Ok(json!({"success":true}))
}
