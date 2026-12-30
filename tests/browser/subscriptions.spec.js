import {test,expect} from '@playwright/test';
const uid='00000000-0000-0000-0000-000000000007';
const url='/dashboard.html?subscriptions=setup';
async function login(page,permission){
 await page.route('**/config.js*',r=>r.fulfill({contentType:'text/javascript',body:'window.SHIFTMV_CONFIG={supabaseUrl:"https://test.supabase.co",supabasePublishableKey:"test-public-key"};'}));
 await page.route('https://test.supabase.co/rest/v1/rpc/shiftmv_ready',r=>r.fulfill({json:true}));
 await page.route('https://esm.sh/@supabase/supabase-js@2.49.1',r=>r.fulfill({contentType:'text/javascript',body:`
 const user={id:"${uid}",email:"viewer@example.com",email_confirmed_at:"2027-01-01"};
 const permission=${JSON.stringify(permission)};
 export function createClient(){return {
  auth:{onAuthStateChange(fn){window.signOut=()=>fn("SIGNED_OUT",null)},async getSession(){return {data:{session:{user}}}},async getUser(){return {data:{user}}}},
  async rpc(name,args){
   if(name==="can_view_subscriptions")return permission;
   if(name==="list_shiftmv_subscriptions"){
    window.reads=(window.reads||0)+1;
    if(window.revoked)return {error:{message:"Subscription read access required"}};
    if(args.after_id)return {data:[]};
    return {data:[{company_id:"a0000000-0000-0000-0000-000000000001",company_name:"Coral Co",plan:"Standard",status:"active",expires_on:"2027-01-08"},{company_id:"b0000000-0000-0000-0000-000000000001",company_name:"Lagoon <b>Test</b>",status:"unrecorded"}]};
   }
   return {data:0};
  },
  from(){return {select(){return this},gte(){return this},order(){return this},limit(){return this},async range(){return {data:[]}}}}
 }}`}));
}
test('subscription setup binds only the signed-in account and requires database approval',async({page})=>{
 await login(page,{error:{code:'PGRST202'}});
 await page.goto(url+'&user_id=untrusted');
 await expect(page.getByText('viewer@example.com')).toBeVisible();
 const script=page.getByLabel('Subscription setup SQL');
 await expect(script).toHaveValue(/create table public.shiftmv_subscriptions/);
 expect(await script.inputValue()).toContain("values('"+uid+"')");
 expect(await script.inputValue()).not.toContain('untrusted');
 expect(await page.evaluate(()=>window.reads)).toBeUndefined();
});
test('no company role or setup URL grants subscription access',async({page})=>{
 await login(page,{data:false});
 await page.goto('/dashboard.html');
 await expect(page.getByText('Your first company workspace.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Subscriptions'})).toHaveCount(0);
 await page.goto(url);
 await expect(page.getByRole('dialog')).toContainText('does not have subscription access');
 expect(await page.evaluate(()=>window.reads)).toBeUndefined();
 await page.goto(url+'&demo=admin');
 await expect(page.getByText('Your team, in rhythm.')).toBeVisible();
 await expect(page.getByRole('button',{name:'Subscriptions'})).toHaveCount(0);
});
test('reader without company can search and filter mobile report, revocation clears data',async({page})=>{
 await page.setViewportSize({width:360,height:740});
 await page.clock.setFixedTime(new Date('2027-01-04T08:00:00Z'));
 await login(page,{data:true});
 await page.goto('/dashboard.html');
 await page.getByRole('button',{name:'Subscriptions'}).click();
 const dialog=page.getByRole('dialog');
 await expect(dialog.locator('article')).toHaveCount(2);
 await expect(dialog).toContainText('Lagoon <b>Test</b>');
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await dialog.getByLabel('Search companies').fill('coral');
 await expect(dialog.locator('article')).toHaveCount(1);
 await dialog.getByLabel('Search companies').clear();
 await dialog.getByLabel('Subscription status').selectOption('due');
 await expect(dialog.locator('article')).toHaveCount(1);
 await expect(dialog.locator('article')).toContainText('Coral Co');
 await page.evaluate(()=>window.revoked=true);
 await dialog.getByRole('button',{name:'Refresh list'}).click();
 await expect(dialog).toContainText('Subscription read access required');
 await expect(dialog).not.toContainText('Coral Co');
 await page.evaluate(()=>window.signOut());
 await expect(dialog).not.toBeVisible();
});