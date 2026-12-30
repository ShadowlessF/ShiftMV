import {test,expect} from '@playwright/test';
test.beforeEach(async({page})=>{
 await page.clock.setFixedTime(new Date('2027-01-04T08:00:00Z'));
});
test('landing, desktop dashboard and mobile layouts',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setViewportSize({width:1440,height:1000});
 await page.goto('/');
 await expect(page.getByRole('heading',{name:/Your team./})).toBeVisible();
 await page.screenshot({path:'test-results/landing-desktop.png',fullPage:true});
 // A full-page screenshot can include content that users cannot scroll to.
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:680});
  await page.mouse.move(width/2,300);
  await page.mouse.wheel(0,10000);
  await expect(page.locator('.landing-footer')).toBeInViewport();
  await page.mouse.wheel(0,-10000);
  await expect(page.locator('.landing-nav')).toBeInViewport();
 }
 await page.setViewportSize({width:1440,height:1000});
 await page.goto('/dashboard.html?demo=admin');
 await expect(page.getByRole('heading',{name:'Your team, in rhythm.'})).toBeVisible();
 await page.screenshot({path:'test-results/dashboard-desktop.png',fullPage:true});
 await page.setViewportSize({width:1024,height:420});
 await page.mouse.move(80,200);
 await page.mouse.wheel(0,1500);
 await expect(page.getByRole('button',{name:/Exit demo/})).toBeInViewport();
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('combobox',{name:'Company',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/dashboard-mobile.png',fullPage:true});
 expect(errors).toEqual([]);
});
test('staff submit leave, owner approves, approval persists and shifts are blocked',async({page})=>{
 await page.goto('/dashboard.html?demo=staff');
 await expect(page.getByRole('button',{name:'Team members',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Settings',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Request leave',exact:false}).first().click();
 await page.getByLabel('First day').fill('2027-01-20');
 await page.getByLabel('Last day').fill('2027-01-22');
 await page.getByLabel('Reason (optional)').fill('Family visit');
 await page.getByRole('button',{name:'Submit request'}).click();
 await expect(page.getByRole('dialog')).not.toBeVisible();
 await page.getByRole('combobox',{name:'Demo role'}).selectOption('admin');
 await page.getByRole('button',{name:/Time off/}).click();
 const request=page.locator('article.list-item').filter({hasText:'Family visit'});
 await request.getByRole('button',{name:'Approve',exact:true}).click();
 await page.getByLabel('Note to staff').fill('Enjoy your time away.');
 await page.getByRole('button',{name:'Confirm approval'}).click();
 await expect(request.locator('.tag')).toHaveText('approved');
 await expect(request).toContainText('Enjoy your time away.');
 await page.getByRole('button',{name:'Roster',exact:true}).click();
 await page.locator('.page-title').getByRole('button',{name:/Add shift/}).click();
 await page.getByRole('dialog').getByRole('combobox',{name:'Team member',exact:true}).selectOption('person-1');
 await page.getByLabel('Date',{exact:true}).fill('2027-01-21');
 await page.getByRole('button',{name:'Save shift'}).click();
 await expect(page.getByRole('dialog').getByRole('alert')).toContainText('approved leave');
 await page.getByRole('button',{name:'Close dialog'}).click();
 await page.reload();
 await page.getByRole('button',{name:/Time off/}).click();
 await expect(page.locator('article.list-item').filter({hasText:'Family visit'}).locator('.tag')).toHaveText('approved');
});
test('company settings stay isolated and survive reload',async({page})=>{
 await page.goto('/dashboard.html?demo=admin');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await page.getByLabel('Company name',{exact:true}).fill('Lagoon Studio');
 await page.getByLabel('Annual allowance (days)').fill('35');
 await page.getByLabel('Guidance visible to your staff').fill('Uniform: navy shirt.');
 await page.getByRole('button',{name:'Save company settings'}).click();
 await page.getByRole('combobox',{name:'Company',exact:true}).selectOption('demo-1');
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByLabel('Annual allowance (days)')).toHaveValue('30');
 await expect(page.getByLabel('Company name',{exact:true})).toHaveValue('Coral Market');
 await page.reload();
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 await expect(page.getByLabel('Company name',{exact:true})).toHaveValue('Lagoon Studio');
 await expect(page.getByLabel('Annual allowance (days)')).toHaveValue('35');
});
test('unconfigured cloud cannot accept credentials or imply cloud saving',async({page})=>{
 await page.route('**/config.js*',route=>route.fulfill({contentType:'text/javascript',body:'window.SHIFTMV_CONFIG={supabaseUrl:"",supabasePublishableKey:""};'}));
 await page.goto('/dashboard.html');
 await expect(page.getByText('Cloud connection is not set up yet.',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Sign in →'})).toBeDisabled();
 await expect(page.getByLabel('Email address')).toBeDisabled();
});
test('invitations are editable records and staff access is limited',async({page})=>{
 await page.goto('/dashboard.html?demo=admin');
 await page.getByRole('button',{name:'Team members',exact:true}).click();
 await page.getByRole('button',{name:'Invite member',exact:false}).click();
 await page.getByLabel('Staff name').fill('New Person');
 await page.getByLabel('Email address').fill('test@example.com');
 await page.getByRole('button',{name:'Prepare invitation'}).click();
 await expect(page.getByText('test@example.com')).toBeVisible();
 await page.getByRole('button',{name:'Revoke',exact:true}).click();
 await expect(page.getByText('test@example.com')).toHaveCount(0);
 await page.getByRole('combobox',{name:'Demo role'}).selectOption('staff');
 await page.getByRole('button',{name:'Roster',exact:true}).click();
 await expect(page.locator('tbody tr')).toHaveCount(1);
});
test('reduced motion preference disables repeating animation',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/dashboard.html?demo=admin');
 const animation=await page.locator('.orbit').first().evaluate(el=>getComputedStyle(el).animationName);
 expect(animation).toBe('none');
});

test('staff see the decision note, can cancel pending leave and regain the reserved days',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/dashboard.html?demo=admin');
 const timeOff=page.getByRole('button',{name:/Time off/});
 const settings=page.getByRole('button',{name:'Settings',exact:true});
 await expect(settings).toBeInViewport({ratio:1});
 await timeOff.click();
 await page.getByRole('button',{name:'Decline',exact:true}).click();
 await page.getByLabel('Note to staff').fill('Please choose alternate dates.');
 await page.getByRole('button',{name:'Confirm decline'}).click();
 await page.getByRole('combobox',{name:'Demo role'}).selectOption('staff');
 await timeOff.click();
 await expect(page.getByText('Admin note: Please choose alternate dates.')).toBeVisible();
 const balance=page.locator('.metric').filter({hasText:'Your annual leave'}).locator('.value');
 await expect(balance).toHaveText('30');
 await page.getByRole('button',{name:/Request leave/}).click();
 await page.getByRole('button',{name:'Submit request'}).click();
 await expect(balance).toHaveText('29');
 await page.getByRole('button',{name:'Cancel request',exact:true}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Cancel request'}).click();
 await expect(balance).toHaveText('30');
 await expect(page.getByText('cancelled',{exact:true})).toBeVisible();
});
