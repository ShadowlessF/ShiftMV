import {test,expect} from '@playwright/test';
import {makeDemo} from '../../core.js';
test.beforeEach(async({page})=>{
 await page.route('**/config.js*',route=>route.fulfill({contentType:'text/javascript',body:'window.SHIFTMV_CONFIG={supabaseUrl:"https://test.supabase.co",supabasePublishableKey:"test-public-key"};'}));
});
test('missing company database pauses registration and keeps demos available',async({page})=>{
 await page.route('https://test.supabase.co/rest/v1/rpc/shiftmv_ready',route=>route.fulfill({status:404,json:{code:'PGRST202'}}));
 await page.goto('/dashboard.html');
 await expect(page.getByText('Cloud setup is in progress.',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Create account',exact:true}).click();
 await expect(page.getByLabel('Email address')).toBeDisabled();
 await expect(page.getByRole('button',{name:'Create account →'})).toBeDisabled();
 await page.getByRole('button',{name:'Explore admin demo'}).click();
 await page.getByRole('button',{name:/Exit demo/}).click();
 await expect(page.getByText('Cloud setup is in progress.',{exact:false})).toBeVisible();
});
test('cloud login opens scoped workspace and failed saves leave the form intact',async({page})=>{
 const db=makeDemo();db.companies=db.companies.slice(0,1);
 for(const key of ['members','shifts','leaves','invitations','activity'])db[key]=db[key].filter(r=>r.company_id==='demo-0');
 await page.route('https://test.supabase.co/rest/v1/rpc/shiftmv_ready',route=>route.fulfill({json:true}));
 await page.route('https://esm.sh/@supabase/supabase-js@2.49.1',route=>route.fulfill({contentType:'text/javascript',body:
  'const db='+JSON.stringify(db)+';let logged=false;export function createClient(){return {auth:{onAuthStateChange(){},async getSession(){return {data:{session:null}}},async signInWithPassword(){logged=true;return {data:{session:{user:{id:"person-0"}}}}},async getUser(){return {data:{user:logged?{id:"person-0"}:null}}},async signOut(){logged=false;return {}}},async rpc(name){return name==="save_shift"?{error:{message:"Connection lost: shift was not saved"}}:{data:0,error:null}},from(name){const mapped=name==="leave_requests"?"leaves":name;return {select(){return this},order(){return this},gte(){return this},limit(){return this},async range(a,b){return {data:db[mapped].slice(a,b+1),error:null}}}}}}'
 }));
 await page.goto('/dashboard.html');
 await page.getByLabel('Email address').fill('owner@example.com');
 await page.getByLabel('Password',{exact:true}).fill('test-password-12345');
 await page.getByRole('button',{name:'Sign in →'}).click();
 await expect(page.getByRole('heading',{name:'Your team, in rhythm.'})).toBeVisible();
 await expect(page.locator('.sync')).toContainText('Cloud');
 await page.getByRole('button',{name:'Add a shift',exact:false}).click();
 await page.getByRole('button',{name:'Save shift'}).click();
 await expect(page.getByRole('dialog').getByRole('alert')).toContainText('shift was not saved');
 await expect(page.getByRole('dialog')).toBeVisible();
 await expect(page.getByRole('button',{name:'Save shift'})).toBeEnabled();
});
