export interface User {id:string;full_name:string;phone:string;role:'manager'|'employee'|'client';store_id:string;store_name:string;store_phone:string;store_code:string;plan_type:string;address:string;orders_enabled:number;delivery_fee:number}
export interface Product {id:string;name:string;barcode:string|null;category:string;selling_price:number;min_stock_alert:number;current_stock:number;latest_cost_price:number;created_at:number}
export type Cell = string|number|null;
export type Row = Record<string,Cell>;
export interface Report {summary:{sales_count:number;revenue:number;cost?:number;gross_profit?:number};inventory:{products:number;low_stock:number};outstanding_debt?:number;losses?:number;trend:{date:string;revenue:number;sales_count:number}[];best_sellers:{product_name:string;quantity:number;revenue:number}[];from:string;to:string}
export interface Field {name:string;label:string;type?:'text'|'password'|'number'|'date'|'tel';required?:boolean;min?:number;max?:number;step?:string;placeholder?:string;options?:{value:string;label:string}[]}
export interface Editor {title:string;description:string;fields:Field[];values?:Record<string,string>;path:string;method?:'POST'|'PATCH';transform?:(values:Record<string,string>)=>Record<string,unknown>}
