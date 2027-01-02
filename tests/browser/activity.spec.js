import {test,expect} from '@playwright/test';
const url='/dashboard.html?activity=setup';
const id='00000000-0000-0000-0000-000000000007';
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function signedIn(page,access,role){
 await page.route('**/config.js*',r=>r.fulfill({contentType:'text/javascript',body:'window.SHIFTMV_CONFIG={supabaseUrl:"https://test.supabase.co",supabasePublishableKey:"test-key"};'}));
 await page.route('https://test.supabase.co/rest/v1/rpc/shiftmv_ready',r=>r.fulfill({json:true}));
 await page.route('https://esm.sh/@supabase/supabase-js@2.49.1',r=>r.fulfill({contentType:'text/javascript',body:`
 const user={id:"${id}",email:"operator@example.com",email_confirmed_at:"2027-01-01"};
 const role=${JSON.stringify(role)},permission=${JSON.stringify(access)};
 const company={id:'a',name:'Cafe',industry:'Food',settings:{annualDays:30}};
 const member={user_id:user.id,company_id:'a',full_name:'Fizan',role,active:true};
 const db={companies:role?[company]:[],members:role?[member]:[]};
 window.touches=[];
 export function createClient(){return {
  auth:{onAuthStateChange(fn){window.logout=()=>fn('SIGNED_OUT',null)},async getSession(){return {data:{session:{user}}}},async getUser(){return {data:{user}}},async signOut(){window.logout();return {}}},
  async rpc(name,args){
   if(name==='shiftmv_activity_access')return permission;
   if(name==='shiftmv_touch')window.touches.push(args);
   if(name==='shiftmv_activity_report'){
    window.report=args;
    if(window.revoked)return {error:{message:'Access denied'}};
    return {data:{companies:[company],team:[{full_name:'Aisha',role:'staff',company:'Cafe',online:true,last_login:'2027-01-04T03:30:00Z',device:'Mobile · Safari'}],
     events:[{kind:args.category==='failed'?'failed':'login',person:'Aisha <b>Ali</b>',at:'2027-01-04T03:30:00Z',company:'Cafe',role:'staff',detail:'Mobile · Safari'}]}};
   }
   return {data:false};
  },
  from(name){return {select(){return this},gte(){return this},order(){return this},limit(){return this},async range(){return {data:db[name]||[]}}}}
 }}`}));
}
test('activity setup uses verified account and independent operator permission',async({page})=>{
 await signedIn(page,{error:{code:'PGRST202'}},null);
 await page.goto(url+'&user_id=untrusted');
 const area=page.getByLabel('Activity setup SQL');
 await expect(area).toHaveValue(/shiftmv_activity_access/);
 const sql=await area.inputValue();
 expect(sql).toContain("insert into public.shiftmv_activity_reader(user_id) values('"+id+"')");
 expect(sql).not.toContain('untrusted');
 expect(sql).not.toContain('shiftmv_subscription_reader');
});
test('platform report supports company filtering, local times and revocation on mobile',async({page})=>{
 await page.setViewportSize({width:320,height:710});
 await signedIn(page,{data:true},null);
 await page.goto(url);
 const dialog=page.getByRole('dialog');
 await expect(dialog).toContainText('Aisha <b>Ali</b>');
 await expect(dialog).toContainText('08:30');
 expect(await page.evaluate(()=>window.report.workspace)).toBeNull();
 await page.locator('#log-company').selectOption('a');
 await page.getByLabel('Event type').selectOption('failed');
 await expect(dialog.locator('article')).toContainText('Failed login');
 expect(await page.evaluate(()=>window.report.workspace)).toBe('a');
 await button(page,'Team status').click();
 await expect(dialog.locator('article')).toContainText('Online');
 await expect(dialog.locator('article')).toContainText('Mobile · Safari');
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 await page.getByLabel('Search logs').fill('missing');
 await expect(dialog).toContainText('No matching records');
 await page.evaluate(()=>window.revoked=true);
 await button(page,'Refresh logs').click();
 await expect(dialog).toContainText('Access denied');
 await expect(dialog).not.toContainText('Aisha');
});
test('staff send presence, cannot see logs and signal explicit exit',async({page})=>{
 await signedIn(page,{data:false},'staff');
 await page.goto('/dashboard.html');
 await expect(page.locator('.welcome')).toBeVisible();
 await expect(button(page,'Activity logs')).toHaveCount(0);
 await page.getByRole('button',{name:/Sign out/}).click();
 await expect(page.locator('#auth-form')).toBeVisible();
 expect(await page.evaluate(()=>window.touches)).toEqual([{workspace:'a',signing_out:false},{workspace:'a',signing_out:true}]);
});
test('normal managers request only their workspace',async({page})=>{
 await signedIn(page,{data:false},'admin');
 await page.goto('/dashboard.html');
 await button(page,'Activity logs').click();
 await expect(page.getByRole('dialog')).toContainText('Signed in');
 await expect(page.locator('#log-company')).toHaveCount(0);
 expect(await page.evaluate(()=>window.report.workspace)).toBe('a');
});
test('demo activity reflects edits without inventing sign-ins',async({page})=>{
 await page.goto('/dashboard.html?demo=admin');
 await button(page,'Settings').click();
 await button(page,'Save staffing').click();
 await button(page,'Overview').click();
 await button(page,'Activity logs').click();
 await expect(page.getByRole('dialog')).toContainText('Company settings updated');
 await expect(page.getByRole('dialog')).toContainText('Fizan Ahmed');
 await button(page,'Team status').click();
 await expect(page.getByRole('dialog')).toContainText('Unavailable');
});
