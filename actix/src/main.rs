use actix_web::{web, App, HttpRequest, HttpResponse, HttpServer, ResponseError, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{PgPool, Postgres, Transaction, Row};
use uuid::Uuid;
use rust_decimal::Decimal;
use std::{fmt, time::Duration};

struct State { db: PgPool, secret: String, legacy: String, client: reqwest::Client }
#[derive(Debug)]
struct Error(StatusCode, &'static str);
impl fmt::Display for Error { fn fmt(&self,f:&mut fmt::Formatter<'_>)->fmt::Result { write!(f,"{}", self.1) } }
impl ResponseError for Error { fn status_code(&self)->StatusCode { self.0 } fn error_response(&self)->HttpResponse { HttpResponse::build(self.0).json(json!({"success":false,"error":self.1})) } }
impl From<sqlx::Error> for Error { fn from(e:sqlx::Error)->Self { log::error!("database operation failed: {e}"); Self(StatusCode::SERVICE_UNAVAILABLE,"Database operation failed") } }
type Result<T> = std::result::Result<T,Error>;
fn bad(s:&'static str)->Error { Error(StatusCode::BAD_REQUEST,s) }
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase")]
struct Claims { user_id: Uuid, store_id: Uuid, user_type: String, exp: usize }
async fn context<'a>(req:&HttpRequest, state:&'a State, manager:bool)->Result<(Claims,Transaction<'a,Postgres>)> {
    let token=req.headers().get("authorization").and_then(|v|v.to_str().ok()).and_then(|v|v.strip_prefix("Bearer ")).ok_or(Error(StatusCode::UNAUTHORIZED,"Sign in required"))?;
    let claims=jsonwebtoken::decode::<Claims>(token,&jsonwebtoken::DecodingKey::from_secret(state.secret.as_bytes()),&jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::HS256)).map_err(|_|Error(StatusCode::UNAUTHORIZED,"Invalid session"))?.claims;
    if !["manager","employee"].contains(&claims.user_type.as_str()) || (manager && claims.user_type!="manager") { return Err(Error(StatusCode::FORBIDDEN,"Staff permission required")); }
    let mut tx=state.db.begin().await?;
    // Local settings cannot leak into another tenant's pooled connection.
    sqlx::query("SELECT set_config('app.current_user_id',$1,true),set_config('app.current_store_id',$2,true),set_config('app.current_user_type',$3,true)").bind(claims.user_id.to_string()).bind(claims.store_id.to_string()).bind(&claims.user_type).execute(&mut *tx).await?;
    let active:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM stores WHERE id=$1 AND is_active=true AND is_deleted=false AND expires_at>now())").bind(claims.store_id).fetch_one(&mut *tx).await?;
    let identity:bool=if claims.user_type=="manager" {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM managers WHERE id=$1 AND store_id=$2)").bind(claims.user_id).bind(claims.store_id).fetch_one(&mut *tx).await?
    } else {
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM employees WHERE id=$1 AND store_id=$2 AND is_active=true)").bind(claims.user_id).bind(claims.store_id).fetch_one(&mut *tx).await?
    };
    let revoked:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM token_blacklist WHERE token=$1 AND expires_at>now())").bind(token).fetch_one(&mut *tx).await?;
    if !active || !identity || revoked { return Err(Error(StatusCode::UNAUTHORIZED,"Session no longer active")); }
    Ok((claims,tx))
}
async fn health(s:web::Data<State>)->Result<HttpResponse> {
    sqlx::query("SELECT 1").execute(&s.db).await?;
    Ok(HttpResponse::Ok().json(json!({"success":true,"service":"actix"})))
}
#[derive(Deserialize)]
struct Search { search:Option<String>, page:Option<i64>, limit:Option<i64> }
async fn products(req:HttpRequest,s:web::Data<State>,q:web::Query<Search>)->Result<HttpResponse> {
    let(c,mut tx)=context(&req,&s,false).await?;
    let limit=q.limit.unwrap_or(50).clamp(1,100); let offset=(q.page.unwrap_or(1).clamp(1,100000)-1)*limit;
    let search=q.search.clone().unwrap_or_default(); if search.len()>120 { return Err(bad("Search too long")); }
    let rows:Vec<Value>=sqlx::query_scalar("SELECT to_jsonb(p)||jsonb_build_object('current_stock',COALESCE((SELECT SUM(current_quantity) FROM stock_batches b WHERE b.product_id=p.id AND b.store_id=$1 AND b.status='active'),0),'latest_cost_price',(SELECT cost_price FROM stock_batches b WHERE b.product_id=p.id AND b.store_id=$1 ORDER BY date_received DESC LIMIT 1)) FROM products p WHERE p.store_id=$1 AND p.is_archived=false AND (p.name ILIKE '%'||$2||'%' OR p.barcode=$2) ORDER BY p.created_at DESC,p.id LIMIT $3 OFFSET $4").bind(c.store_id).bind(search).bind(limit).bind(offset).fetch_all(&mut *tx).await?;
    tx.commit().await?; Ok(HttpResponse::Ok().json(json!({"success":true,"products":rows})))
}
#[derive(Deserialize)]
struct Product { name:String, barcode:Option<String>, category:Option<String>, min_stock_alert:Option<i32>, initial_quantity:i32, #[serde(with="rust_decimal::serde::float")] cost_price:Decimal }
fn money(d:Decimal)->bool { d>Decimal::ZERO && d<=Decimal::from(9_999_999) && d.scale()<=3 }
async fn create_product(req:HttpRequest,s:web::Data<State>,b:web::Json<Product>)->Result<HttpResponse> {
    if b.name.trim().len()<2 || b.name.len()>200 || b.barcode.as_ref().is_some_and(|x|x.len()>100) || b.category.as_ref().is_some_and(|x|x.len()>100) || !(0..=1_000_000).contains(&b.initial_quantity) || !money(b.cost_price) || b.min_stock_alert.unwrap_or(5)<0 { return Err(bad("Invalid product fields")); }
    let(c,mut tx)=context(&req,&s,true).await?;
    // Serialize catalog mutations per store to enforce plan limits and barcode uniqueness.
    let plan:String=sqlx::query_scalar("SELECT plan_type FROM stores WHERE id=$1 FOR UPDATE").bind(c.store_id).fetch_one(&mut *tx).await?;
    let count:i64=sqlx::query_scalar("SELECT count(*) FROM products WHERE store_id=$1 AND is_archived=false").bind(c.store_id).fetch_one(&mut *tx).await?;
    let max=match plan.as_str(){"trial"|"basic"=>50,"medium"=>200,"pro"|"premium"|"enterprise"=>9999,_=>0};
    if count>=max { return Err(Error(StatusCode::FORBIDDEN,"Product plan limit reached")); }
    let barcode=b.barcode.as_deref().filter(|s|!s.trim().is_empty());
    if let Some(code)=barcode { let exists:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM products WHERE store_id=$1 AND barcode=$2 AND is_archived=false)").bind(c.store_id).bind(code).fetch_one(&mut *tx).await?; if exists { return Err(Error(StatusCode::CONFLICT,"Barcode already exists")); } }
    let p:Value=sqlx::query_scalar("INSERT INTO products(store_id,name,barcode,category,min_stock_alert) VALUES($1,$2,$3,$4,$5) RETURNING to_jsonb(products)").bind(c.store_id).bind(b.name.trim()).bind(barcode).bind(&b.category).bind(b.min_stock_alert.unwrap_or(5)).fetch_one(&mut *tx).await?;
    let id:Uuid=p["id"].as_str().unwrap().parse().unwrap();
    if b.initial_quantity>0 { intake(&mut tx,&c,id,b.initial_quantity,b.cost_price).await?; }
    tx.commit().await?; Ok(HttpResponse::Created().json(json!({"success":true,"product":p})))
}
async fn intake(tx:&mut Transaction<'_,Postgres>,c:&Claims,id:Uuid,qty:i32,cost:Decimal)->Result<()> {
    let batch:Uuid=sqlx::query_scalar("INSERT INTO stock_batches(store_id,product_id,cost_price,initial_quantity,current_quantity) VALUES($1,$2,$3,$4,$4) RETURNING id").bind(c.store_id).bind(id).bind(cost).bind(qty).fetch_one(&mut **tx).await?;
    sqlx::query("INSERT INTO stock_movements(store_id,product_id,batch_id,movement_type,quantity_change,cost_price) VALUES($1,$2,$3,'restock',$4,$5)").bind(c.store_id).bind(id).bind(batch).bind(qty).bind(cost).execute(&mut **tx).await?; Ok(())
}
#[derive(Deserialize)]
struct Stock { product_id:Uuid, quantity:i32, #[serde(with="rust_decimal::serde::float")] cost_price:Decimal }
async fn restock(req:HttpRequest,s:web::Data<State>,b:web::Json<Stock>)->Result<HttpResponse> {
    if !(1..=1_000_000).contains(&b.quantity)||!money(b.cost_price){return Err(bad("Invalid stock fields"));}
    let(c,mut tx)=context(&req,&s,true).await?;
    let id:Option<Uuid>=sqlx::query_scalar("SELECT id FROM products WHERE id=$1 AND store_id=$2 AND is_archived=false FOR UPDATE").bind(b.product_id).bind(c.store_id).fetch_optional(&mut *tx).await?;
    if id.is_none(){return Err(Error(StatusCode::NOT_FOUND,"Product not found"));}
    intake(&mut tx,&c,b.product_id,b.quantity,b.cost_price).await?; tx.commit().await?;
    Ok(HttpResponse::Created().json(json!({"success":true})))
}
#[derive(Deserialize)]
struct Sale { product_id:Uuid, quantity:i32, #[serde(with="rust_decimal::serde::float")] selling_price:Decimal, idempotency_key:Uuid }
async fn sell(req:HttpRequest,s:web::Data<State>,b:web::Json<Sale>)->Result<HttpResponse> {
    if !(1..=1_000_000).contains(&b.quantity)||!money(b.selling_price)||b.selling_price*Decimal::from(b.quantity)>Decimal::from(9_999_999){return Err(bad("Invalid sale fields"));}
    let(c,mut tx)=context(&req,&s,false).await?;
    let id:Option<Uuid>=sqlx::query_scalar("SELECT id FROM products WHERE id=$1 AND store_id=$2 AND is_archived=false FOR UPDATE").bind(b.product_id).bind(c.store_id).fetch_optional(&mut *tx).await?;
    if id.is_none(){return Err(Error(StatusCode::NOT_FOUND,"Product not found"));}
    let prefix=format!("{}:{}:",c.store_id,b.idempotency_key);
    let exists:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM sales WHERE store_id=$1 AND idempotency_key LIKE $2)").bind(c.store_id).bind(format!("{prefix}%")).fetch_one(&mut *tx).await?;
    if exists { return Err(Error(StatusCode::CONFLICT,"Sale already recorded; refresh history before retrying")); }
    let batches=sqlx::query("SELECT id,current_quantity,cost_price FROM stock_batches WHERE product_id=$1 AND store_id=$2 AND status='active' AND current_quantity>0 ORDER BY date_received,id FOR UPDATE").bind(b.product_id).bind(c.store_id).fetch_all(&mut *tx).await?;
    let available:i64=batches.iter().map(|r|i64::from(r.get::<i32,_>("current_quantity"))).sum();
    if available<i64::from(b.quantity){return Err(Error(StatusCode::CONFLICT,"Insufficient stock"));}
    let mut left=b.quantity; let mut ids=Vec::new();
    for row in batches { if left==0 {break;} let batch:Uuid=row.get("id"); let take=left.min(row.get("current_quantity")); let cost:Decimal=row.get("cost_price");
        sqlx::query("UPDATE stock_batches SET current_quantity=current_quantity-$1,status=CASE WHEN current_quantity=$1 THEN 'empty' ELSE 'active' END WHERE id=$2 AND store_id=$3").bind(take).bind(batch).bind(c.store_id).execute(&mut *tx).await?;
        let sale:Uuid=sqlx::query_scalar("INSERT INTO sales(store_id,product_id,batch_id,employee_id,manager_id,quantity_sold,selling_price,cost_price,idempotency_key,total_amount_paid) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$6*$7) RETURNING id").bind(c.store_id).bind(b.product_id).bind(batch).bind(if c.user_type=="employee"{Some(c.user_id)}else{None}).bind(if c.user_type=="manager"{Some(c.user_id)}else{None}).bind(take).bind(b.selling_price).bind(cost).bind(format!("{prefix}{batch}")).fetch_one(&mut *tx).await?;
        sqlx::query("INSERT INTO stock_movements(store_id,product_id,batch_id,movement_type,quantity_change,cost_price,selling_price,reference_type,reference_id) VALUES($1,$2,$3,'sale',$4,$5,$6,'sale',$7)").bind(c.store_id).bind(b.product_id).bind(batch).bind(-take).bind(cost).bind(b.selling_price).bind(sale).execute(&mut *tx).await?;
        ids.push(sale); left-=take;
    }
    tx.commit().await?; Ok(HttpResponse::Created().json(json!({"success":true,"sale":{"sales_ids":ids,"quantity":b.quantity,"total":(b.selling_price*Decimal::from(b.quantity)).to_string()}})))
}
// Compatibility bridge: not a claim that unmigrated legacy routes are secured or rewritten.
async fn legacy(req:HttpRequest,body:web::Bytes,s:web::Data<State>)->Result<HttpResponse> {
    let path=req.uri().path();
    if !path.starts_with("/api/") || path.contains("..") || path.starts_with("/api/admin") || path=="/api/test" { return Err(Error(StatusCode::NOT_FOUND,"Route unavailable")); }
    let method=reqwest::Method::from_bytes(req.method().as_str().as_bytes()).map_err(|_|bad("Invalid method"))?;
    let mut up=s.client.request(method,format!("{}{}",s.legacy,req.uri())).body(body.to_vec());
    for name in ["authorization","content-type"] { if let Some(v)=req.headers().get(name).and_then(|v|v.to_str().ok()){up=up.header(name,v);} }
    let response=up.send().await.map_err(|_|Error(StatusCode::BAD_GATEWAY,"Legacy service unavailable; do not blindly retry a write"))?;
    let status=StatusCode::from_u16(response.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    if status.is_server_error(){return Err(Error(StatusCode::BAD_GATEWAY,"Legacy service failed"));}
    let data=response.bytes().await.map_err(|_|Error(StatusCode::BAD_GATEWAY,"Legacy response failed"))?;
    if data.len()>4*1024*1024{return Err(Error(StatusCode::BAD_GATEWAY,"Response too large"));}
    Ok(HttpResponse::build(status).insert_header(("content-type","application/json")).insert_header(("x-service","legacy")).body(data))
}
#[actix_web::main]
async fn main()->std::io::Result<()> {
    env_logger::init();
    let secret=std::env::var("JWT_SECRET").expect("JWT_SECRET required (same as legacy)"); assert!(secret.len()>=32,"JWT secret must be at least 32 bytes");
    let db=sqlx::postgres::PgPoolOptions::new().max_connections(10).acquire_timeout(Duration::from_secs(5)).connect(&std::env::var("DATABASE_URL").expect("DATABASE_URL required")).await.expect("Database connection failed");
    let legacy=std::env::var("LEGACY_API_URL").unwrap_or_else(|_|"https://opalex1234.vercel.app".into()); assert!(legacy.starts_with("https://"),"Legacy upstream must use HTTPS");
    let state=web::Data::new(State{db,secret,legacy:legacy.trim_end_matches('/').into(),client:reqwest::Client::builder().timeout(Duration::from_secs(15)).redirect(reqwest::redirect::Policy::none()).build().unwrap()});
    let port=std::env::var("PORT").unwrap_or_else(|_|"8080".into()).parse::<u16>().expect("Invalid port");
    HttpServer::new(move|| App::new().app_data(state.clone()).app_data(web::PayloadConfig::new(65536)).app_data(web::JsonConfig::default().limit(65536).error_handler(|_,_|bad("Invalid JSON body").into()))
        .wrap(actix_web::middleware::DefaultHeaders::new().add(("X-Content-Type-Options","nosniff")).add(("Cache-Control","no-store")))
        .route("/api/health",web::get().to(health))
        .service(web::resource("/api/products").route(web::get().to(products)).route(web::post().to(create_product)).default_service(web::to(legacy)))
        .service(web::resource("/api/stock").route(web::post().to(restock)).default_service(web::to(legacy)))
        .service(web::resource("/api/sales").route(web::post().to(sell)).default_service(web::to(legacy)))
        .default_service(web::to(legacy)))
        .bind(("0.0.0.0",port))?.run().await
}
#[cfg(test)]
mod tests { use super::*; #[test] fn monetary_bounds(){ assert!(money(Decimal::new(12345,3))); assert!(!money(Decimal::ZERO)); assert!(!money(Decimal::new(12345,4))); assert!(!money(Decimal::from(-1))); } }
