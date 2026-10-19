import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {title:'Matjari — Store workspace',description:'A calmer way to manage your store. Barcode-first sales, inventory and daily operations.'};
export default function Layout({children}:{children:React.ReactNode}) {return <html lang="en"><body>{children}</body></html>;}
