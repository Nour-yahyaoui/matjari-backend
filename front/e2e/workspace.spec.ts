import {test,expect,type Page} from '@playwright/test';
const password='test-workspace-password-123';
async function register(page:Page,phone:string){
 await page.goto('/');await page.getByRole('button',{name:'Create a store',exact:true}).click();
 await page.getByLabel('Your full name').fill('Nour Test');await page.getByLabel('Store name').fill('Test Boutique');
 await page.getByLabel('Phone number').fill(phone);await page.getByLabel('Password',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Create workspace',exact:true}).click();
 await expect(page.getByRole('heading',{name:/Good .*Nour/})).toBeVisible();
}
async function nav(page:Page,name:string){await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();}
async function seed(page:Page,name='Test coffee'){
 await nav(page,'Products');await page.getByRole('button',{name:'Add product',exact:true}).click();
 const dialog=page.getByRole('dialog');await dialog.getByLabel('Barcode').fill('619000000001');await dialog.getByLabel('Product name').fill(name);
 await dialog.getByLabel('Category').fill('Essentials');await dialog.getByLabel('Selling price').fill('5.000');await dialog.getByLabel('Cost per unit').fill('2.000');await dialog.getByLabel('Opening quantity').fill('10');
 await dialog.getByRole('button',{name:'Save changes'}).click();await expect(dialog).toBeHidden();await expect(page.getByRole('cell',{name,exact:true})).toBeVisible();
}
async function scan(page:Page){await nav(page,'Sell');await page.getByLabel('Ready when you are').fill('619000000001');await page.getByLabel('Ready when you are').press('Enter');await expect(page.locator('.bag-item')).toHaveCount(1);}
async function write(page:Page,path:string,body:unknown){const r=await page.request.post(`/api/${path}`,{headers:{Origin:'http://127.0.0.1:3100','Idempotency-Key':crypto.randomUUID()},data:body});expect(r.ok(),await r.text()).toBeTruthy();return r.json();}

test('manager: barcode sale, receipt, void, debt repayment and flat-order delivery',async({page})=>{
 await register(page,'+21670000001');await seed(page);
 const cookies=await page.context().cookies();const session=cookies.find(c=>c.name==='matjari_session');expect(session?.httpOnly).toBe(true);expect(session?.sameSite).toBe('Strict');
 await scan(page);await page.getByRole('button',{name:'Complete sale',exact:true}).click();await expect(page.locator('.receipt-success')).toContainText('5.000');
 await nav(page,'Sales');await page.getByRole('button',{name:'Receipt',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Test coffee');await page.getByRole('button',{name:'Done',exact:true}).click();
 await page.getByRole('button',{name:'Void',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();await expect(page.locator('.badge-voided')).toBeVisible();
 await scan(page);await page.getByRole('button',{name:'debt',exact:true}).click();await page.locator('.bag').getByLabel('Customer name').fill('Debt Customer');await page.getByRole('button',{name:'Complete sale',exact:true}).click();await expect(page.locator('.receipt-success')).toBeVisible();
 await nav(page,'Debts');await page.getByRole('button',{name:'Record payment'}).click();await page.getByRole('dialog').getByRole('button',{name:'Save changes'}).click();await expect(page.locator('.badge-paid')).toBeVisible();
 await scan(page);await page.getByRole('button',{name:'Create flat order',exact:true}).click();const order=page.getByRole('dialog');await order.getByLabel('Customer name').fill('Flat Customer');await order.getByLabel('Phone number').fill('+21670000999');await order.getByLabel('Delivery fee').fill('1.500');await order.getByRole('button',{name:'Save changes'}).click();await expect(order).toBeHidden();
 await nav(page,'Flat orders');await page.getByRole('button',{name:'Confirm',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();await expect(page.locator('.badge-confirmed')).toBeVisible();
 await page.getByRole('button',{name:'Deliver',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();await expect(page.locator('.badge-delivered')).toBeVisible();
 const products=await (await page.request.get('/api/products')).json();expect(products.products[0].current_stock).toBe(8);
 const blocked=await page.request.post('/api/orders',{headers:{Origin:'http://127.0.0.1:3100'},data:{}});expect(blocked.status()).toBe(404);
 await nav(page,'Reports');await expect(page.getByRole('button',{name:'Export CSV'})).toBeEnabled();
});

test('a committed sale with a lost response survives reload and retries without duplication',async({page})=>{
 await register(page,'+21670000002');await seed(page);await scan(page);
 let first=true;let originalKey:string|undefined;
 await page.route('**/api/sales',async route=>{
  if(route.request().method()==='POST'){
   const key=route.request().headers()['idempotency-key'];
   if(first){first=false;originalKey=key;const result=await route.fetch();expect(result.ok()).toBeTruthy();await route.abort('failed');return;}
   expect(key).toBe(originalKey);
  }
  await route.continue();
 });
 await page.getByRole('button',{name:'Complete sale',exact:true}).click();await expect(page.getByRole('button',{name:'Retry same sale',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Clear bag'})).toBeDisabled();await expect(page.locator('.product-card').first()).toBeDisabled();
 page.on('dialog',dialog=>void dialog.accept());await page.reload();await nav(page,'Sell');await expect(page.getByRole('button',{name:'Retry same sale',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Retry same sale',exact:true}).click();await expect(page.locator('.receipt-success')).toBeVisible();
 const sales=await (await page.request.get('/api/sales')).json();expect(sales.total).toBe(1);
 const products=await (await page.request.get('/api/products')).json();expect(products.products[0].current_stock).toBe(9);
});

test('employee access is enforced in both the mobile UI and Rust API',async({page})=>{
 await page.setViewportSize({width:390,height:844});await register(page,'+21670000003');
 await write(page,'employees',{full_name:'Employee Test',phone:'+21670000004',password,daily_salary:'25.000'});
 await page.getByRole('button',{name:'Open navigation'}).click();await page.getByTitle('Sign out').click();await expect(page.getByRole('heading',{name:'Welcome back.'})).toBeVisible();
 await page.getByLabel('Phone number').fill('+21670000004');await page.getByLabel('Password',{exact:true}).fill(password);await page.getByLabel('Sign in as').selectOption('employee');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('heading',{name:/Good .*Employee/})).toBeVisible();await page.getByRole('button',{name:'Open navigation'}).click();await expect(page.locator('.sidebar').getByRole('button',{name:'Team',exact:true})).toHaveCount(0);
 const denied=await page.request.get('/api/employees');expect(denied.status()).toBe(403);
 await page.getByRole('button',{name:'Close navigation'}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
