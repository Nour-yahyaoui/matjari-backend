mod api;
mod auth;
mod db;
mod inventory;
mod operations;

use actix_web::{web, App, HttpRequest, HttpResponse, HttpServer};
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};

#[derive(Clone)]
pub struct Config { pub database: String, pub session_key: String, pub registration: bool, pub admin_key: Option<String> }
#[derive(Debug)]
pub struct Error(pub u16, pub String);
pub type Result<T> = std::result::Result<T, Error>;
impl std::fmt::Display for Error { fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f,"{}",self.1) } }
impl actix_web::ResponseError for Error {
 fn status_code(&self) -> actix_web::http::StatusCode { actix_web::http::StatusCode::from_u16(self.0).unwrap_or(actix_web::http::StatusCode::INTERNAL_SERVER_ERROR) }
 fn error_response(&self) -> HttpResponse { HttpResponse::build(self.status_code()).json(json!({"success":false,"error":self.1})) }
}
impl From<rusqlite::Error> for Error {
 fn from(e: rusqlite::Error)->Self {
  log::error!("Database operation failed: {e}");
  match &e {
   rusqlite::Error::SqliteFailure(code,_) if code.code==rusqlite::ErrorCode::ConstraintViolation => Self(409,"This record conflicts with existing data or a database constraint".into()),
   rusqlite::Error::SqliteFailure(code,_) if code.code==rusqlite::ErrorCode::DatabaseBusy => Self(503,"Database busy; retry using the same request key".into()),
   _=>Self(500,"Database operation failed".into())
  }
 }
}
pub fn bad(message: &str)->Error { Error(400,message.into()) }
pub fn missing()->Error { Error(404,"Record not found".into()) }
pub fn denied()->Error { Error(403,"You do not have permission for this action".into()) }
pub fn now()->i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs() as i64 }
pub fn id()->String { uuid::Uuid::new_v4().to_string() }
pub fn text<'a>(v:&'a Value,key:&str,min:usize,max:usize)->Result<&'a str> {
 let s=v.get(key).and_then(Value::as_str).ok_or_else(||bad(&format!("{key} is required")))?.trim();
 if s.chars().count()<min || s.len()>max { return Err(bad(&format!("Invalid {key}"))); } Ok(s)
}
pub fn optional(v:&Value,key:&str,max:usize)->Result<String> {
 match v.get(key) { None|Some(Value::Null)=>Ok(String::new()),Some(Value::String(s)) if s.len()<=max=>Ok(s.trim().into()),_=>Err(bad(&format!("Invalid {key}"))) }
}
pub fn integer(v:&Value,key:&str,min:i64,max:i64)->Result<i64> {
 let n=v.get(key).and_then(Value::as_i64).ok_or_else(||bad(&format!("Invalid {key}")))?;
 if n<min || n>max { return Err(bad(&format!("{key} is out of range"))); } Ok(n)
}
// Decimal strings only: never round binary floating-point money into the database.
pub fn money(v:&Value,key:&str,zero:bool)->Result<i64> {
 let s=text(v,key,1,16)?; let mut parts=s.split('.'); let whole=parts.next().unwrap_or(""); let frac=parts.next().unwrap_or("");
 if parts.next().is_some() || whole.is_empty() || !whole.bytes().all(|b|b.is_ascii_digit()) || frac.len()>3 || !frac.bytes().all(|b|b.is_ascii_digit()) { return Err(bad(&format!("{key} must be a decimal string with up to 3 decimal places"))); }
 let major:i64=whole.parse().map_err(|_|bad("Amount is too large"))?;
 let minor:i64=format!("{frac:0<3}").parse().map_err(|_|bad("Invalid amount"))?;
 let amount=major.checked_mul(1000).and_then(|n|n.checked_add(minor)).ok_or_else(||bad("Amount is too large"))?;
 if amount < (if zero {0} else {1}) || amount>999_999_999 {return Err(bad("Amount is out of range"));} Ok(amount)
}
#[derive(Clone)]
pub struct Input { pub method:String,pub path:String,pub query:HashMap<String,String>,pub body:Value,pub token:String,pub key:String,pub peer:String,pub admin:String }
async fn handler(req:HttpRequest,body:web::Bytes,config:web::Data<Config>)->Result<HttpResponse> {
 let value=if body.is_empty(){json!({})}else{serde_json::from_slice(&body).map_err(|_|bad("Invalid JSON"))?};
 let q=web::Query::<HashMap<String,String>>::from_query(req.query_string()).map_err(|_|bad("Invalid query"))?.into_inner();
 let header=|name:&str|req.headers().get(name).and_then(|s|s.to_str().ok()).unwrap_or("").to_string();
 let input=Input{method:req.method().to_string(),path:req.path().trim_end_matches('/').into(),query:q,body:value,token:header("authorization").strip_prefix("Bearer ").unwrap_or("").into(),key:header("idempotency-key"),peer:req.peer_addr().map(|s|s.ip().to_string()).unwrap_or_default(),admin:header("x-admin-key")};
 let config=config.get_ref().clone();
 let value=web::block(move||api::dispatch(&config,input)).await.map_err(|_|Error(500,"Request processing failed".into()))??;
 Ok(HttpResponse::Ok().json(value))
}
#[actix_web::main]
async fn main()->std::io::Result<()> {
 dotenvy::dotenv().ok(); env_logger::init();
 let session_key=std::env::var("SESSION_KEY").expect("SESSION_KEY required: use a random secret of at least 32 characters");
 assert!(session_key.len()>=32,"SESSION_KEY is too short");
 let database=std::env::var("DATABASE_PATH").unwrap_or_else(|_|"data/matjari.sqlite".into());
 if let Some(parent)=std::path::Path::new(&database).parent(){ if !parent.as_os_str().is_empty(){std::fs::create_dir_all(parent)?;} }
 let config=Config{database,session_key,registration:std::env::var("ALLOW_REGISTRATION").unwrap_or_else(|_|"true".into())=="true",admin_key:std::env::var("ADMIN_KEY").ok().filter(|s|s.len()>=32)};
 db::initialize(&config).expect("Database initialization failed");
 let port=std::env::var("PORT").unwrap_or_else(|_|"8080".into()).parse::<u16>().expect("Invalid PORT");
 HttpServer::new(move||App::new().app_data(web::Data::new(config.clone())).app_data(web::PayloadConfig::new(65536))
 .wrap(actix_web::middleware::DefaultHeaders::new().add(("Cache-Control","no-store")).add(("X-Content-Type-Options","nosniff")))
 .default_service(web::to(handler))).client_request_timeout(Duration::from_secs(15)).bind(("0.0.0.0",port))?.run().await
}
#[cfg(test)]
mod tests;
