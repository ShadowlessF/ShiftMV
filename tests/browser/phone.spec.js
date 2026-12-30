import {test,expect} from '@playwright/test';
test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
test.beforeEach(async({page})=>{
 await page.clock.setFixedTime(new Date('2027-01-04T08:00:00Z'));
});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const fits=async page=>expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
test('phone managers can view and edit one day without scrolling sideways',async({page})=>{
 await page.goto('/dashboard.html?demo=admin');
 await button(page,'Roster').tap();
 await expect(page.getByRole('group',{name:'Choose day'})).toBeVisible();
 await expect(page.locator('.roster')).not.toBeVisible();
 await button(page,'Wednesday 6 January').tap();
 const edit=page.getByRole('button',{name:/Aisha Ali.*Morning/});
 await edit.tap();
 await expect(page.getByLabel('Date',{exact:true})).toHaveValue('2027-01-06');
 await page.getByLabel('Shift name').fill('Opening team');
 await button(page,'Save shift').tap();
 await expect(page.getByText('Opening team',{exact:true})).toBeVisible();
 await button(page,'Next week').tap();
 await expect(button(page,'Wednesday 13 January')).toHaveAttribute('aria-pressed','true');
 await button(page,'Today').tap();
 await expect(button(page,'Monday 4 January')).toHaveAttribute('aria-pressed','true');
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 await expect(button(page,'Team members')).toBeInViewport();
 await button(page,'Team members').tap();
 await expect(page.getByRole('heading',{name:'Company team'})).toBeInViewport();
 await expect(page.locator('.directory').getByText('Aisha Ali')).toBeVisible();
 await fits(page);
 await button(page,'Roster').tap();
 await page.setViewportSize({width:1300,height:850});
 await expect(page.locator('.roster')).toBeVisible();
 await expect(page.getByRole('group',{name:'Choose day'})).toHaveCount(0);
});
test('small phone staff can view their seven days and open leave without manager controls',async({page})=>{
 await page.setViewportSize({width:320,height:680});
 await page.goto('/dashboard.html?demo=staff');
 await button(page,'Roster').tap();
 await expect(page.locator('.personal-day')).toHaveCount(7);
 await expect(page.locator('.personal-day').first()).toContainText('06:00');
 await expect(page.locator('.personal-day').last()).toContainText('Off');
 await expect(button(page,'Auto-roster')).toHaveCount(0);
 await fits(page);
 await button(page,'Request leave').tap();
 await expect(page.getByRole('dialog')).toBeVisible();
 await button(page,'Close dialog').tap();
 await fits(page);
});
test('phone landing page, team, settings and application list fit a narrow viewport',async({page})=>{
 await page.setViewportSize({width:360,height:740});
 await page.goto('/');
 await fits(page);
 await page.goto('/dashboard.html?demo=admin');
 await fits(page);
 for(const name of ['Roster','Team members',/Time off/,'Settings']){
  await page.getByRole('navigation',{name:'Workspace'}).getByRole('button',{name}).tap();
  await fits(page);
  await expect(page.getByRole('heading',{level:1})).toBeInViewport();
 }
});
