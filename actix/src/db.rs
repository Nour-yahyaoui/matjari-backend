use crate::{Config, Result};
use rusqlite::{Connection, params_from_iter, types::ValueRef};
use serde_json::{Value, Map};
use std::time::Duration;
pub fn connect(config:&Config)->Result<Connection>{
 let db=Connection::open(&config.database)?;
 db.busy_timeout(Duration::from_secs(5))?;
 db.pragma_update(None,"foreign_keys","ON")?;
 Ok(db)
}
pub fn initialize(config:&Config)->Result<()> {
 let db=connect(config)?;
 db.pragma_update(None,"journal_mode","WAL")?;
 db.execute_batch(include_str!("../db.sql"))?;
 Ok(())
}
pub fn rows(db:&Connection,sql:&str,params:&[&dyn rusqlite::ToSql])->Result<Vec<Value>>{
 let mut stmt=db.prepare(sql)?;
 let names:Vec<String>=stmt.column_names().iter().map(|s|s.to_string()).collect();
 let records=stmt.query_map(params_from_iter(params.iter()),|r|{
  let mut obj=Map::new();
  for (i,name) in names.iter().enumerate(){
   let value=match r.get_ref(i)? {ValueRef::Null=>Value::Null,ValueRef::Integer(n)=>n.into(),ValueRef::Real(n)=>serde_json::json!(n),ValueRef::Text(t)=>String::from_utf8_lossy(t).to_string().into(),ValueRef::Blob(_)=>Value::Null};
   obj.insert(name.clone(),value);
  } Ok(Value::Object(obj))
 })?;
 Ok(records.collect::<std::result::Result<Vec<_>,_>>()?)
}
pub fn one(db:&Connection,sql:&str,params:&[&dyn rusqlite::ToSql])->Result<Value>{rows(db,sql,params)?.into_iter().next().ok_or_else(crate::missing)}
pub fn audit(db:&Connection,a:&crate::auth::Actor,action:&str,entity:&str)->Result<()> {
 db.execute("INSERT INTO audit_logs(id,store_id,user_id,action,entity_id) VALUES(?1,?2,?3,?4,?5)",rusqlite::params![crate::id(),a.store,a.id,action,entity])?; Ok(())
}
pub fn count(db:&Connection,sql:&str,params:&[&dyn rusqlite::ToSql])->Result<i64>{ Ok(db.query_row(sql,params_from_iter(params.iter()),|r|r.get(0))?) }
