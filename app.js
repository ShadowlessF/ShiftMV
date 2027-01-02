import {defaults as attendanceDefaults,locationSettings,readAttendance,locate,verifyPosition,dashboard,reportDialog} from './operations.js';
import {toolsBar,inbox,swapsPanel,demoSwap,demoAlerts} from './exchange.js';
import {localActivity,openActivity} from './activity.js?v=2.8';
import {subscriptionLink,openSubscriptions} from './subscriptions.js?v=2.8';
import {timeCard,attendanceLog,demoPunch} from './attendance.js?v=3.0';
import {staffingPanel,bindStaffing,readStaffCount,syncMinimum,teamSummary} from './staffing.js?v=2.5';
import {icons,phoneRoster} from './phone.js';
import {planWeek,assessLeave,defaultRules,availabilityFor} from './planner.js?v=2.6';
import {rosterRulesPanel,readRules,copyHours,previewBody,coveragePanel} from './roster-ui.js';
import {defaults,today,addDays,monday,daysBetween,shiftHours,shiftOverlapsLeave,escapeHtml as e,csvCell,availableDays,checkLeave,makeDemo} from './core.js';
import {connect,call,loadWorkspace} from './cloud.js?v=3.0';
const $=s=>document.querySelector(s), root=$('#root'), modal=$('#modal');
let client=null,db=null,demo=false,uid=null,cid=null,page='overview',week=monday(),authMode='login',busy=false,loadedAt=null,loadError='',recovering=false,generation=0,refreshing=false;
const key='shiftmv-workspaces-demo-v1';
let dayIndex=daysBetween(week,today())-1;
function jumpToToday(){week=monday();dayIndex=daysBetween(week,today())-1;}
const titles={overview:'Overview',roster:'Weekly roster',team:'Your team',leave:'Time off',settings:'Company settings'};
function initials(name){return name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();}
function avatar(m,i=0){return '<span class="avatar '+(['','pink','cyan'][i%3])+'">'+e(initials(m.full_name))+'</span>';}
function company(){return db?.companies.find(c=>c.id===cid);}
function member(){return db?.members.find(m=>m.company_id===cid&&m.user_id===uid&&m.active);}
function manager(){return ['owner','admin'].includes(member()?.role);}
function scoped(name){return (db?.[name]||[]).filter(v=>v.company_id===cid);}
function team(){return scoped('members').filter(m=>m.active&&(manager()||m.user_id===uid));}
function person(id){return scoped('members').find(m=>m.user_id===id)?.full_name||'Team member';}
function ownLeaves(){return scoped('leaves').filter(l=>manager()||l.user_id===uid);}
function shifts(){return scoped('shifts').filter(s=>manager()||s.user_id===uid);}
function fmtDay(d,options={day:'numeric',month:'short'}){return new Intl.DateTimeFormat('en-GB',{...options,timeZone:'UTC'}).format(new Date(d+'T12:00:00Z'));}
function time(t){return t?.slice(0,5)||'';}
function dayName(d){return fmtDay(d,{weekday:'short'});}
function relative(iso){return new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(iso));}
function logo(){return '<a class="logo" href="./"><i class="brandmark">ϟ</i>Shift<span>MV</span></a>';}
function notify(message){$('#toast').textContent=message;clearTimeout(notify.timer);notify.timer=setTimeout(()=>$('#toast').textContent='',6000);}
function show(title,body){modal.innerHTML='<div class="panel-head"><h2 id="dialog-title">'+e(title)+'</h2><button class="ghost" data-action="close" aria-label="Close dialog">✕</button></div><div class="dialog-body">'+body+'</div>';modal.showModal();}
function close(){modal.close();modal.innerHTML='';}
function formError(form,error){let box=form.querySelector('.error-text');if(!box){box=document.createElement('p');box.className='error-text';box.setAttribute('role','alert');form.append(box);}box.textContent=error.message||String(error);}
function noteActivity(description){db.activity.unshift({id:crypto.randomUUID(),company_id:cid,actor_id:uid,description,created_at:new Date().toISOString()});}
function persist(){localStorage.setItem(key,JSON.stringify(db));}
async function mutation(name,args,demoChange,form){
 if(busy)return;
 busy=true;const buttons=[...document.querySelectorAll('button[type=submit]')];buttons.forEach(b=>b.disabled=true);
 try{
  if(demo){
   const previous=structuredClone(db), previousId=cid;
   try{demoChange();demoAlerts(db,previous,cid);persist();}catch(err){db=previous;cid=previousId;throw err;}
  }else{const result=await call(name,args);if(name==='create_company'){cid=result;page='overview';}}
  close();
  if(!demo){try{await refresh();}catch(err){loadError='Saved, but the refreshed view could not be loaded. Please refresh.';notify(loadError);render();return;}}
  render();notify(demo?'Saved in this browser · demo only':'Saved to your company workspace');
 }catch(error){if(form&&form.isConnected)formError(form,error);else notify(error.message);}
 finally{busy=false;buttons.forEach(b=>b.disabled=false);}
}
async function refresh(){
 if(demo)return;
 const token=generation;
 const fresh=await loadWorkspace();
 if(token!==generation||(!busy&&refreshing&&modal.open))return;
 db=fresh;uid=fresh.user.id;loadedAt=new Date();loadError='';
 const allowed=db.members.filter(m=>m.user_id===uid&&m.active).map(m=>m.company_id);
 db.companies=db.companies.filter(c=>allowed.includes(c.id));
 if(!allowed.includes(cid))cid=db.companies[0]?.id||null;
 if(!manager()&&['team','settings'].includes(page))page='overview';
}
function startDemo(role='admin'){
 generation++;demo=true;
 try{db=JSON.parse(localStorage.getItem(key));}catch{}
 if(!db||!Array.isArray(db.companies)||!Array.isArray(db.members)||!Array.isArray(db.shifts)||!Array.isArray(db.leaves))db=makeDemo();
 uid=role==='staff'?'person-1':'person-0';cid=db.companies.find(c=>db.members.some(m=>m.company_id===c.id&&m.user_id===uid&&m.active))?.id;
 page=location.hash==='#roster'?'roster':'overview';render();
}
let connectionNotice='';
function auth(){
 root.innerHTML='<div class="auth-layout"><section class="auth-story">'+logo()+'<div class="eyebrow">Your team, in sync</div><h1>A better rhythm<br>for <span>every day.</span></h1><p>One place for your people, their shifts, and the time they need away.</p><div class="orbit-art" aria-hidden="true">'+Array.from({length:9},()=>'<i></i>').join('')+'</div></section><section class="auth-main"><div class="auth-card"><div class="phone-logo">'+logo()+'</div>'+
 '<div class="eyebrow" style="margin-bottom:15px">Welcome to ShiftMV</div><h2>'+({login:'Your work starts here.',signup:'Make yourself at home.',reset:'Reset your password.',password:'Choose a new password.'}[authMode])+'</h2><p>One personal account. Access only the companies you belong to.</p>'+
 (!client?'<div class="notice info" role="status">'+e(connectionNotice||'Cloud connection is not set up yet. Explore the demo below.')+(connectionNotice?' <a href="dashboard.html">Try again</a>':'')+'</div>':'')+
 (!['password','reset'].includes(authMode)?'<div class="tabs"><button data-auth="login" class="'+(authMode==='login'?'active':'')+'">Sign in</button><button data-auth="signup" class="'+(authMode==='signup'?'active':'')+'">Create account</button></div>':'<div style="height:24px"></div>')+
 '<form id="auth-form" class="form-stack">'+(authMode!=='password'?'<label>Email address<input name="email" type="email" autocomplete="email" required placeholder="you@company.com" '+(!client?'disabled':'')+'></label>':'')+
 (authMode!=='reset'?'<label>Password<input name="password" type="password" minlength="12" autocomplete="'+(authMode==='login'?'current-password':'new-password')+'" required '+(!client?'disabled':'')+'></label>':'')+
 (authMode==='signup'?'<p class="hint">Use at least 12 characters. You’ll confirm your email before creating or joining a company.</p>':'')+
 '<button type="submit" class="primary" '+(!client?'disabled':'')+'>'+({login:'Sign in →',signup:'Create account →',reset:'Send reset link',password:'Save new password'}[authMode])+'</button><p class="error-text" role="alert"></p></form>'+
 (authMode==='login'?'<button class="ghost sub-link" data-auth="reset">Forgot password?</button>':authMode!=='password'?'<button class="ghost sub-link" data-auth="login">Back to sign in</button>':'')+
 '<hr class="divider"><div class="row"><button data-demo="admin" style="flex:1">Explore admin demo</button><button data-demo="staff" style="flex:1">Staff demo</button></div><p class="footer-note">Demo data stays in this browser. No real accounts are created.<br><a href="./">← Back to ShiftMV</a></p></div></section></div>';
}
const activitySetup=new URLSearchParams(location.search).get('activity')==='setup';
let activityOpened=false,lastTouch='',touchTime=0;
async function touch(signingOut=false){
 if(demo||!client||!uid||(!cid&&!signingOut)||!['company','allowed'].includes(db?.logAccess))return;
 const key=uid+'/'+cid;
 if(!signingOut&&(document.hidden||lastTouch===key&&Date.now()-touchTime<20000))return;
 lastTouch=key;touchTime=Date.now();
 try{await call('shiftmv_touch',{workspace:cid,signing_out:signingOut});}
 catch{lastTouch='';} // A connection issue must never prevent opening or leaving the workspace.
}
setInterval(()=>void touch(),30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void touch();});
function activityLink(){
 if(!manager()&&(demo||(!activitySetup&&db.logAccess!=='allowed')))return '';
 const label=!demo&&db.logAccess==='allowed'?'All companies':'Workspace';
 return '<div class="subscription-entry"><span>'+label+'</span><button data-action="activity">Activity logs</button></div>';
}
function viewActivity(){
 return openActivity({modal,show,user:db.user,access:db.logAccess,setup:activitySetup&&!demo,workspace:manager()?cid:null,call,demo,
  fallback:()=>localActivity(company(),scoped('members'),shifts(),scoped('activity'))});
}
const subscriptionSetup=new URLSearchParams(location.search).get('subscriptions')==='setup';
let openedSubscriptions=false;
function platformLink(){
 return activityLink()+(demo?'':subscriptionLink(db.subscriptionAccess,subscriptionSetup));
}
function viewSubscriptions(){
 if(demo||!db)return;
 return openSubscriptions({modal,show,access:db.subscriptionAccess,user:db.user,call});
}
function onboarding(){
 root.innerHTML='<div class="onboarding">'+logo()+'<div class="page-title"><div class="eyebrow">Let’s get started</div><h1 style="margin:14px 0">Your first company workspace.</h1><p>If your company invited you, use the same verified email address and check invitations.</p></div><div class="row wrap" style="margin-bottom:24px"><button data-action="accept">Check invitations</button><button data-action="signout" class="ghost">Sign out</button></div>'+platformLink()+createCompanyForm()+'</div>';
}
function createCompanyForm(){return '<form id="company-form" class="panel panel-body form-stack"><label>Company name<input name="name" minlength="2" maxlength="100" required placeholder="Your business name"></label><label>Your name<input name="person" maxlength="100" required></label><label>Business type<select name="industry">'+['Café & restaurant','Retail','Hospitality','Salon & wellness','Office & services','Other'].map(v=>'<option>'+v+'</option>').join('')+'</select></label><button type="submit" class="primary">Create company workspace</button><p class="error-text" role="alert"></p></form>';}
function render(){
 if(!db)return auth();
 void touch();
 if(activitySetup&&!demo&&!activityOpened&&!modal.open){
  activityOpened=true;
  void viewActivity();
 }else if(subscriptionSetup&&!demo&&!openedSubscriptions&&!modal.open){
  openedSubscriptions=true;
  void viewSubscriptions();
 }
 if(!company()||!member())return onboarding();
 const keepDetails=$('#daily-detail')?.open;
 const m=member(),pending=ownLeaves().filter(l=>l.status==='pending').length;
 root.innerHTML='<div class="app"><aside class="sidebar">'+logo()+'<select class="company-select" id="company-switch" aria-label="Company">'+db.companies.filter(c=>db.members.some(m=>m.company_id===c.id&&m.user_id===uid&&m.active)).map(c=>'<option value="'+e(c.id)+'" '+(c.id===cid?'selected':'')+'>'+e(c.name)+'</option>').join('')+'</select><div><div class="nav-label">Your workspace</div><nav class="nav" aria-label="Workspace">'+Object.keys(titles).filter(k=>manager()||!['team','settings'].includes(k)).map(k=>'<button data-page="'+k+'" class="'+(page===k?'active':'')+'" '+(page===k?'aria-current="page"':'')+'><span class="nav-icon" aria-hidden="true">'+icons[k]+'</span>'+({overview:'Overview',roster:'Roster',team:'Team members',leave:'Time off',settings:'Settings'}[k])+(k==='leave'&&pending?'<span class="tag">'+pending+'</span>':'')+'</button>').join('')+'</nav></div><div class="sidebar-bottom">'+
 (demo?'<div class="demo-control"><strong>Demo workspace</strong><small style="display:block">Sample data · saved locally</small><select id="demo-role" aria-label="Demo role"><option value="admin" '+(manager()?'selected':'')+'>Owner view</option><option value="staff" '+(uid==='person-1'?'selected':'')+'>Staff · Aisha</option><option value="peer" '+(uid==='person-2'?'selected':'')+'>Staff · Ibrahim</option></select></div>':'<div class="cloud-account"><span class="hint">Your personal account</span><button class="ghost" data-action="accept">Check invitations</button></div>')+
 '<div class="row profile">'+avatar(m)+'<div><strong>'+e(m.full_name)+'</strong><br><small>'+e(m.role)+' · '+(demo?'Demo':'Company member')+'</small></div></div><button class="ghost" data-action="signout">'+(demo?'Exit demo ↗':'Sign out ↗')+'</button></div></aside><div class="workspace"><header class="topbar"><div><strong>'+e(company().name)+'</strong><p>'+e(company().industry)+' <span class="muted"> / '+titles[page]+'</span></p></div><div class="sync"><i class="dot '+(!loadError?'pulse':'')+'"></i>'+e(demo?'Demo · saved in this browser':loadError?'Refresh needed':loadedAt?'Cloud · updated '+loadedAt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'Cloud workspace')+'</div><button class="ghost" data-action="refresh" aria-label="Refresh workspace">↻ Refresh</button>'+avatar(m)+'</header><div class="content">'+(loadError?'<div class="notice error" style="margin-bottom:20px">'+e(loadError)+'</div>':'')+({overview:overview,roster:roster,team:teamPage,leave:leavePage,settings:settingsPage}[page])()+'<p class="footer-note">'+(demo?'DEMO MODE · Changes are saved only in this browser.':'Company data is saved to the cloud. All times use Maldives local time.')+' · <a href="legacy-dashboard.html" target="_blank" rel="noopener">Original scheduling & cost demo ↗</a></p></div></div></div>';
 if(keepDetails&&$('#daily-detail'))$('#daily-detail').open=true;
 if(page==='settings'&&manager())bindStaffing($('#settings-form'),team());
}
function title(text,sub,action=''){return '<div class="row between page-title page-'+page+'"><div><h1>'+text+'</h1><p>'+sub+'</p></div>'+action+'</div>';}
function metric(label,value,sub,icon,highlight=false){return '<article class="panel metric '+(highlight?'metric-highlight':'')+'"><span class="metric-icon" aria-hidden="true">'+icon+'</span><small>'+label+'</small><div class="value">'+value+'</div><small>'+sub+'</small></article>';}
function toolsContext(){
 const admin=manager();
 const staff=scoped('members').filter(m=>admin||m.user_id===uid);
 return {cid,uid,staff,manager:admin,ready:demo||db.tools==='ready',name:company().name,shifts:shifts(),person,relative,
  leaves:ownLeaves(),rules:{...attendanceDefaults,...company().settings.attendance},
  peers:demo?scoped('members').filter(m=>m.active&&m.role==='staff'):scoped('peers'),
  swaps:scoped('swaps').filter(r=>admin||[r.requester,r.peer].includes(uid)),
  alerts:scoped('alerts').filter(n=>n.user_id===uid).slice(0,100)};
}
function panelContent(){
 const ctx=toolsContext();
 return toolsBar(ctx)+(ctx.manager&&page==='overview'?dashboard(ctx):'');
}
function staffPanel(){
 tickAttendance.panel=panelContent();
 return '<div id="staff-panel">'+tickAttendance.panel+'</div>';
}
async function swapAction(step,swap_id=null,shift_id=null,partner=null,form){
 const c=toolsContext();
 if(!c.ready)throw Error('Staff tools are unavailable.');
 const args={cid,step,swap_id,shift_id,partner};
 await mutation('shiftmv_swap',args,()=>{demoSwap(db,c,args);noteActivity('Shift swap · '+step);},form);
}
let logWeek;
function attendanceCard(){
 tickAttendance.last=timeCard(shifts(),uid,manager(),demo,Date.now(),toolsContext().rules);
 return '<div id="attendance-slot">'+tickAttendance.last+'</div>';
}
function openAttendance(first){
 logWeek=first;
 const heading=manager()?'Team attendance':'My attendance';
 const body=attendanceLog(shifts(),logWeek,person,manager(),Date.now(),toolsContext().rules);
 if(modal.open){modal.querySelector('.dialog-body').innerHTML=body;modal.scrollTop=0;}
 else show(heading,body);
}
async function punch(id,action,version,form){
 const s=shifts().find(row=>row.id===id&&row.user_id===uid);
 if(!s||s.version!==version)throw Error('Shift changed. Refresh and try again.');
 if(action==='out'&&!form){
  show('Check out now?','<form class="form-stack" id="checkout-form" data-id="'+e(id)+'" data-version="'+version+'"><p>End your attendance for '+e(s.label)+'? You can only check in once per shift.</p><div class="form-actions"><button type="button" data-action="close">Cancel</button><button class="primary" type="submit">Confirm check-out</button></div></form>');
  return;
 }
 const ctx=toolsContext();
 let position={};
 if(action==='in'&&ctx.rules.geo){
  if(!ctx.ready)throw Error('Location verification is unavailable. Refresh before checking in.');
  const button=$('[data-punch="in"]');
  if(button){button.disabled=true;button.textContent='Checking location…';}
  try{
   position=await locate();
   if(cid!==ctx.cid||uid!==ctx.uid||!db)throw Error('Workspace changed. Try again.');
   verifyPosition(ctx.rules,position);
  }finally{
   if(button){button.disabled=false;button.textContent='Check in';}
  }
 }
 await mutation('record_attendance',{shift_id:id,action,expected_version:version,...position},()=>{
  const saved=JSON.parse(localStorage.getItem(key)||'null');
  if(saved&&JSON.stringify(saved)!==JSON.stringify(db))throw Error('Demo data changed. Refresh before checking attendance.');
  demoPunch(shifts(),uid,s,action);
  if(action==='in'){s.site_verified=ctx.rules.geo;s.attendance_grace=ctx.rules.grace;}
 },form);
}
// Re-evaluate time boundaries while the page is open, without refreshing the whole roster.
function tickAttendance(){
 const slot=$('#attendance-slot');
 if(!slot||document.hidden||modal.open||busy||!db)return;
 const html=timeCard(shifts(),uid,manager(),demo,Date.now(),toolsContext().rules);
 const panel=$('#staff-panel');
 if(panel){
  const content=panelContent();
  if(content!==tickAttendance.panel){
   const opened=$('#daily-detail')?.open;
   panel.innerHTML=content;tickAttendance.panel=content;
   if(opened&&$('#daily-detail'))$('#daily-detail').open=true;
  }
 }
 if(html!==tickAttendance.last){slot.innerHTML=html;tickAttendance.last=html;}
}
setInterval(tickAttendance,5000);
document.addEventListener('visibilitychange',tickAttendance);
function overview(){
 const ws=shifts().filter(s=>s.day>=week&&s.day<=addDays(week,6)),pending=ownLeaves().filter(l=>l.status==='pending'),me=member(),settings=company().settings;
 const hours=ws.reduce((a,s)=>a+shiftHours(s),0),onToday=shifts().filter(s=>s.day===today()).length;
 const days=Array.from({length:7},(_,i)=>addDays(week,i)),totals=days.map(d=>ws.filter(s=>s.day===d).reduce((a,s)=>a+shiftHours(s),0)),max=Math.max(1,...totals);
 return title('Your team, in rhythm.',e(fmtDay(today(),{weekday:'long',day:'numeric',month:'long',year:'numeric'})),manager()?'<button class="primary" data-action="new-shift">＋ Add a shift</button>':'<button class="primary" data-action="request-leave">＋ Request leave</button>')+
 attendanceCard()+staffPanel()+platformLink()+
 '<section class="welcome"><div class="welcome-text"><div class="eyebrow">'+(manager()?'Your company at a glance':'Your personal workspace')+'</div><h2>Hello, '+e(me.full_name.split(' ')[0])+'. Let’s make it a good day.</h2><p>'+ (pending.length?'You have '+pending.length+' '+(manager()?'leave requests to review.':'leave requests awaiting a decision.'):'Your workspace is up to date. Here’s what’s happening with your team.')+'</p></div><div class="orbit" aria-hidden="true"></div><div class="orbit two" aria-hidden="true"></div><div class="floating-card" aria-hidden="true"><small>This week’s rhythm</small><strong>'+hours+' <span class="accent">hrs</span></strong><small>Across '+ws.length+' assignments</small></div></section>'+
 '<div class="metrics">'+metric(manager()?'Team members':'Annual days available',manager()?team().length:availableDays(ownLeaves(),uid,'annual',today().slice(0,4),settings),manager()?'Active in this company':'This calendar year','♧')+metric('Scheduled hours',hours+'<span style="font-size:16px;color:var(--muted)"> h</span>',fmtDay(week)+' – '+fmtDay(addDays(week,6)),'◷')+metric('Shifts today',onToday,'Maldives local time','▦')+metric('Pending leave',pending.length,manager()?'Awaiting a decision':'We’ll show the decision here','↗',true)+'</div>'+
 '<div class="grid2"><section class="panel"><div class="panel-head row between"><div><h2>This week’s rhythm</h2><small>Scheduled hours by day</small></div><button class="ghost" data-page="roster">View roster ↗</button></div><div class="panel-body"><div class="bar-chart">'+days.map((d,i)=>'<div class="bar-group"><small>'+totals[i]+'h</small><div class="bar" style="height:'+Math.max(3,totals[i]/max*100)+'px;animation-delay:'+i*.05+'s"></div><small>'+dayName(d)+'</small></div>').join('')+'</div></div></section><section class="panel"><div class="panel-head row between"><h2>Leave requests</h2><span class="tag">'+pending.length+' pending</span></div><div class="panel-body">'+(pending.slice(0,3).map(l=>'<div class="list-item"><div class="row"><span class="avatar pink">'+e(initials(person(l.user_id)))+'</span><div class="person-info"><p>'+e(person(l.user_id))+'</p><small>'+e(l.kind)+' · '+fmtDay(l.starts_on)+' – '+fmtDay(l.ends_on)+'</small></div><button class="ghost spacer" data-page="leave" aria-label="View leave request">↗</button></div></div>').join('')||'<div class="empty"><h3>All caught up.</h3><p>No pending requests.</p></div>')+'</div></section></div>'+
 '<div class="grid2" style="margin-top:22px"><section class="panel"><div class="panel-head row between"><h2>'+(manager()?'Today’s team':'Your next shifts')+'</h2><span class="tag"><i class="dot"></i> '+(demo?'Sample schedule':'Scheduled')+'</span></div><div class="panel-body">'+(shifts().filter(s=>manager()?s.day===today():s.day>=today()).sort((a,b)=>(a.day+a.start_time).localeCompare(b.day+b.start_time)).slice(0,5).map(s=>'<div class="list-item row between"><div class="row"><span class="avatar cyan">'+e(initials(person(s.user_id)))+'</span><div class="person-info"><p>'+e(person(s.user_id))+'</p><small>'+fmtDay(s.day)+' · '+e(s.label)+'</small></div></div><span class="tag">'+time(s.start_time)+' – '+time(s.end_time)+'</span></div>').join('')||'<div class="empty">No shifts scheduled here yet.</div>')+'</div></section><section class="panel"><div class="panel-head"><h2>'+(manager()?'Recent activity':'Company notes')+'</h2></div><div class="panel-body">'+(manager()?(scoped('activity').slice(0,4).map(a=>'<div class="activity-item"><i class="dot"></i><div><p>'+e(a.description)+'</p><small>'+relative(a.created_at)+'</small></div></div>').join('')||'<p class="hint">Your company activity will appear here.</p>'):'<p style="white-space:pre-wrap">'+e(settings.requirements||'Your admin hasn’t added company notes yet.')+'</p>')+'</div></section></div>';
}
let draft=null;
function previewRoster(rebuild=false){
 if(!manager()||page!=='roster')return;
 if(addDays(week,6)<today())throw Error('Choose this week or a future week.');
 const c=company(),rules=c.settings.autoRoster||defaultRules(),weeklyHours=c.settings.weeklyHours;
 const from=week<today()?today():week;
 const members=team(),existing=scoped('shifts');
 const result=planWeek({cid,week,members,shifts:existing,leaves:scoped('leaves'),weeklyHours,rules,from,rebuild});
 const snapshot=Object.fromEntries(existing.filter(s=>s.day>=addDays(week,-2)&&s.day<=addDays(week,13)).map(s=>[s.id,s.version]));
 draft={...result,cid,week,from,rebuild,rules,weeklyHours,version:c.version,snapshot,name:c.name,
  eligible:members.filter(m=>availabilityFor(m,rules).some(Boolean)).length,
  source:demo?JSON.stringify(db):null};
 modal.classList.add('plan-dialog');
 show('Auto-roster preview',previewBody(draft,person,fmtDay));
 modal.scrollTop=0;
}
modal.addEventListener('close',()=>{modal.classList.remove('plan-dialog');draft=null;});
async function savePlan(form){
 const p=draft;
 if(!p||!manager()||p.cid!==cid||p.week!==week||p.version!==company().version||p.from<today())
  throw Error('This preview is out of date. Refresh and generate a new roster.');
 if(!p.required||(!p.additions.length&&!p.removals.length))return;
 const ids=p.removals.map(s=>s.id);
 const args={cid,week_start:week,company_version:p.version,expected_shifts:p.snapshot,remove_ids:ids,proposed:p.additions};
 await mutation('apply_roster',args,()=>{
  const saved=localStorage.getItem(key);
  if((saved&&saved!==p.source)||JSON.stringify(db)!==p.source)throw Error('The roster changed. Close this preview, refresh and try again.');
  db.shifts=db.shifts.filter(s=>s.company_id!==cid||!ids.includes(s.id));
  db.shifts.push(...p.additions.map(s=>({...s,id:crypto.randomUUID(),version:1})));
  noteActivity('Auto-roster · '+p.additions.length+' shifts added, '+ids.length+' removed');
 },form);
}
function roster(){
 const days=Array.from({length:7},(_,i)=>addDays(week,i)),ws=shifts().filter(s=>days.includes(s.day));
 return title('Roster',manager()?'Generate a draft from opening hours or assign shifts by hand.':'Your shifts and approved time off.',manager()?'<div class="row wrap"><button data-action="new-shift">＋ Add shift</button><button class="primary" data-action="preview-roster">Auto-roster</button></div>':'<button class="primary phone-leave" data-action="request-leave">Request leave</button>')+
 attendanceCard()+staffPanel()+
 (manager()?'<div class="panel planner-strip row between wrap"><div><strong>Auto-rostering</strong><p class="hint">'+(company().settings.autoRoster?'Company hours and staffing saved':'Default hours 06:00–22:00 daily · 1 person at a time')+' · '+team().filter(m=>availabilityFor(m,company().settings.autoRoster||defaultRules()).some(Boolean)).length+' included</p></div><button data-action="roster-settings">Opening hours & staffing</button></div>':'')+
 '<div class="panel roster-panel"><div class="toolbar"><div class="row"><button data-week="-1" aria-label="Previous week">‹</button><span class="week-label">'+fmtDay(week)+' – '+fmtDay(addDays(week,6))+'</span><button data-week="1" aria-label="Next week">›</button></div><div class="row"><button data-action="this-week">Today</button><button data-action="export" aria-label="Export CSV"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 16v5h16v-5"/></svg><span> Export CSV</span></button></div></div>'+
 phoneRoster({days,index:dayIndex,team:team(),shifts:shifts(),leaves:ownLeaves(),manager:manager(),fmtDay,today:today(),weeklyHours:company().settings.weeklyHours})+
 '<div class="table-scroll weekly-grid"><table class="data-table roster"><thead><tr><th>Team member</th>'+days.map(d=>'<th>'+dayName(d)+'<br><span style="color:'+(d===today()?'var(--pink)':'var(--text)')+'">'+fmtDay(d)+'</span></th>').join('')+'<th>Hours</th></tr></thead><tbody>'+
 team().map((m,i)=>'<tr><td><div class="row">'+avatar(m,i)+'<div class="person-info"><p>'+e(m.full_name)+'</p><small>'+e(m.department)+'</small></div></div></td>'+days.map(d=>{
 const s=ws.find(s=>s.user_id===m.user_id&&s.day===d),leave=ownLeaves().find(l=>l.user_id===m.user_id&&l.status==='approved'&&l.starts_on<=d&&l.ends_on>=d);
 return '<td><button class="shift '+(leave?'leave':s?(time(s.start_time)>='12:00'?'evening':''):'off')+'" '+(!manager()||leave?'disabled':'data-shift-user="'+e(m.user_id)+'" data-shift-day="'+d+'"')+' aria-label="'+e(m.full_name+' '+d+' '+(leave?'Approved leave':s?s.label:'Add shift'))+'">'+(leave?'<strong>On leave</strong><small>'+e(leave.kind)+'</small>':s?'<strong>'+e(s.label)+'</strong><span>'+time(s.start_time)+'–'+time(s.end_time)+'</span>':manager()?'+':'—')+'</button></td>';}).join('')+'<td><strong style="color:'+(ws.filter(s=>s.user_id===m.user_id).reduce((a,s)=>a+shiftHours(s),0)>company().settings.weeklyHours?'var(--warn)':'inherit')+'">'+ws.filter(s=>s.user_id===m.user_id).reduce((a,s)=>a+shiftHours(s),0)+'h</strong></td></tr>').join('')+'</tbody></table></div><div class="toolbar hint"><span><span class="accent">●</span> Morning &nbsp; <span style="color:var(--cyan)">●</span> Evening &nbsp; <span style="color:var(--green)">●</span> Approved leave</span><span>Company target: '+company().settings.weeklyHours+'h/week · highlighted when exceeded</span></div></div><div class="notice info" style="margin-top:18px">All times are Maldives local time. Overnight shifts end the following day. Hours show scheduled duration, including breaks; this view is not a payroll calculation.</div>';
}
function teamPage(){
 if(!manager())return '';
 return title('Good work starts with people.','Invite colleagues and give each person the right access.','<button class="primary" data-action="invite">＋ Invite member</button>')+
 '<section class="panel"><div class="panel-head row between"><h2>Company team</h2><span class="tag">'+team().length+' active</span></div>'+teamSummary(company().settings,team())+'<div class="table-scroll"><table class="data-table directory"><thead><tr><th>Person</th><th>Department</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>'+scoped('members').map((m,i)=>'<tr><td><div class="row">'+avatar(m,i)+'<div class="person-info"><p>'+e(m.full_name)+'</p><small>'+(m.user_id===uid?'You':'Company member')+'</small></div></div></td><td>'+e(m.department)+'</td><td><span class="tag">'+e(m.role)+'</span></td><td>'+ (m.active?'<span style="color:var(--green)">Active</span>':'<span class="muted">Suspended</span>')+'</td><td>'+(m.role!=='owner'&&m.user_id!==uid&&(member().role==='owner'||m.role==='staff')?'<button class="ghost" data-edit-member="'+e(m.user_id)+'">Edit</button>':'')+'</td></tr>').join('')+'</tbody></table></div></section>'+
 '<section class="panel" style="margin-top:22px"><div class="panel-head"><h2>Invitations</h2><p class="hint">Share the sign-in link yourself. Invitations do not send email automatically and expire after 7 days.</p></div><div class="panel-body">'+(scoped('invitations').map(inv=>'<div class="list-item row between wrap"><div><strong>'+e(inv.full_name)+'</strong><p>'+e(inv.email)+'</p><small>'+e(inv.role)+' · '+(new Date(inv.expires_at)<new Date()?'Expired':'Expires '+relative(inv.expires_at))+'</small></div><button data-revoke="'+e(inv.id)+'" '+(inv.role==='admin'&&member().role!=='owner'?'disabled':'')+'>Revoke</button></div>').join('')||'<div class="empty">No pending invitations.</div>')+'</div></section>';
}
function leavePage(){
 const settings=company().settings,leaves=ownLeaves(),year=today().slice(0,4);
 return title('Room for life outside work.','Apply for time off and keep every decision in one place.','<button class="primary" data-action="request-leave">＋ Request leave</button>')+
 '<div class="metrics">'+metric('Your annual leave',availableDays(leaves,uid,'annual',year,settings),'Available calendar days · '+year,'☀')+metric('Your sick leave',availableDays(leaves,uid,'sick',year,settings),'Available calendar days · '+year,'♡')+metric('Pending requests',leaves.filter(l=>l.status==='pending').length,manager()?'Across this company':'Your requests','◷')+metric('Approved requests',leaves.filter(l=>l.status==='approved').length,'Recorded in this workspace','✓',true)+'</div>'+
 '<div class="notice info" style="margin-bottom:20px">Balances use calendar days and include pending requests. These are configurable company allowances; historical leave must be accounted for before operational use. Split requests that cross a calendar year.</div>'+
 '<section class="panel"><div class="panel-head"><h2>'+(manager()?'Company leave applications':'Your applications')+'</h2></div><div class="panel-body">'+(leaves.map(l=>'<article class="list-item"><div class="row between wrap"><div><div class="row"><h3>'+e(person(l.user_id))+'</h3><span class="tag '+l.status+'">'+l.status+'</span></div><p style="margin:8px 0;font-size:13px">'+e(l.kind)+' · '+fmtDay(l.starts_on,{day:'numeric',month:'short',year:'numeric'})+' – '+fmtDay(l.ends_on)+' · '+daysBetween(l.starts_on,l.ends_on)+' day(s)</p><p class="hint" style="white-space:pre-wrap">'+e(l.reason||'No reason provided')+'</p>'+(l.decision_note?'<p class="hint" style="margin-top:8px">Admin note: '+e(l.decision_note)+'</p>':'')+'</div><div class="row wrap">'+(l.status==='pending'&&manager()&&l.user_id!==uid?'<button data-review="'+e(l.id)+'" data-decision="check">Check cover</button><button data-review="'+e(l.id)+'" data-decision="rejected">Decline</button><button class="primary" data-review="'+e(l.id)+'" data-decision="approved">Approve</button>':'')+(l.status==='pending'&&l.user_id===uid?'<button data-cancel-leave="'+e(l.id)+'">Cancel request</button>':'')+'</div></div>'+(l.user_id===uid&&manager()&&l.status==='pending'?'<p class="hint" style="margin-top:10px">Another company admin must review your request.</p>':'')+'</article>').join('')||'<div class="empty"><h3>A little breathing room.</h3><p>Your leave applications will appear here.</p></div>')+'</div></section>';
}
function settingsPage(){
 if(!manager())return '';
 const c=company(),s=c.settings;
 return title('Make this workspace yours.','Company-specific settings for the way your team works.','<button data-action="new-company">＋ Add company</button>')+
 '<form id="settings-form" class="form-stack">'+staffingPanel(s,team())+locationSettings(s,demo||db.tools==='ready')+'<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>Company profile</h2></div><div class="panel-body form-stack"><label>Company name<input name="name" value="'+e(c.name)+'" required minlength="2" maxlength="100"></label><label>Business type<input name="industry" value="'+e(c.industry)+'" required maxlength="80"></label><label>Departments (one per line)<textarea name="departments" required>'+e(s.departments.join('\n'))+'</textarea></label><label>Weekly hours target<input type="number" name="weeklyHours" value="'+s.weeklyHours+'" required min="1" max="84" step=".5"></label><p class="hint">Used for roster warnings. This does not determine statutory working-hour limits or overtime pay.</p></div></section><section class="panel"><div class="panel-head"><h2>Leave policy</h2></div><div class="panel-body form-stack"><div class="form-row"><label>Annual allowance (days)<input name="annualDays" type="number" required min="0" max="365" value="'+s.annualDays+'"></label><label>Sick allowance (days)<input name="sickDays" type="number" required min="0" max="365" value="'+s.sickDays+'"></label></div><label>Annual leave notice (days)<input name="noticeDays" type="number" required min="0" max="365" value="'+s.noticeDays+'"></label><p class="hint">Calendar-year allowances. Pending and approved requests reserve days. Sick, unpaid and other leave do not use the annual notice period.</p><div class="notice">Confirm each company’s policy against applicable employment requirements before use. These settings are not legal certification.</div></div></section></div>'+
 rosterRulesPanel(c,team())+
 '<section class="panel"><div class="panel-head row between"><h2>Shift patterns</h2><button type="button" data-action="add-pattern">＋ Add pattern</button></div><div class="panel-body stack" id="patterns">'+s.shiftPatterns.map(patternFields).join('')+'</div></section><section class="panel"><div class="panel-head"><h2>Company requirements & notes</h2></div><div class="panel-body"><label>Guidance visible to your staff<textarea name="requirements" maxlength="3000" placeholder="Uniforms, break arrangements, handovers, minimum coverage…">'+e(s.requirements)+'</textarea></label><p class="hint" style="margin-top:10px">Written guidance is shown to staff. Only the structured leave and scheduling rules above are enforced automatically.</p></div></section><div class="form-actions"><button type="submit" class="primary">Save company settings</button></div><p class="error-text" role="alert"></p></form>';
}
function patternFields(p){return '<div class="pattern"><label>Pattern name<input class="pattern-name" value="'+e(p.name)+'" maxlength="60" required></label><label>Starts<input class="pattern-start" type="time" value="'+e(p.start)+'" required></label><label>Ends<input class="pattern-end" type="time" value="'+e(p.end)+'" required></label><button type="button" data-action="remove-pattern" aria-label="Remove pattern">✕</button></div>';}
function shiftDialog(userId,day){
 const s=scoped('shifts').find(s=>s.user_id===userId&&s.day===day),patterns=company().settings.shiftPatterns;
 if(s?.checked_in_at){openAttendance(monday(s.day));return;}
 show(s?'Edit shift':'Add a shift','<form id="shift-form" class="form-stack"><label>Team member<select name="user" '+(userId?'disabled':'')+'>'+team().map(m=>'<option value="'+e(m.user_id)+'" '+(m.user_id===userId?'selected':'')+'>'+e(m.full_name)+'</option>').join('')+'</select></label><label>Date<input name="day" type="date" value="'+(day||today())+'" '+(day&&userId?'readonly':'')+' required></label><label>Use a pattern<select id="shift-pattern"><option value="">Custom shift</option>'+patterns.map((p,i)=>'<option value="'+i+'">'+e(p.name)+' · '+p.start+'–'+p.end+'</option>').join('')+'</select></label><label>Shift name<input name="label" value="'+e(s?.label||patterns[0].name)+'" required maxlength="60"></label><div class="form-row"><label>Start time<input name="start" type="time" required value="'+time(s?.start_time||patterns[0].start)+'"></label><label>End time<input name="end" type="time" required value="'+time(s?.end_time||patterns[0].end)+'"></label></div><p class="hint">An end time before the start means an overnight shift. Approved leave and overlapping shifts are blocked.</p><input name="version" type="hidden" value="'+(s?.version||0)+'"><div class="form-actions">'+(s?'<button type="button" class="danger" data-delete-shift="'+e(s.id)+'" data-version="'+s.version+'">Remove shift</button>':'')+'<button type="submit" class="primary">Save shift</button></div><p class="error-text" role="alert"></p></form>');
}
function requestLeave(){show('A little time for you.','<form id="leave-form" class="form-stack"><label>Leave type<select name="kind"><option value="annual">Annual leave</option><option value="sick">Sick leave</option><option value="unpaid">Unpaid leave</option><option value="other">Other leave</option></select></label><div class="form-row"><label>First day<input type="date" name="first" required min="'+today()+'" value="'+today()+'"></label><label>Last day<input type="date" name="last" required min="'+today()+'" value="'+today()+'"></label></div><label>Reason (optional)<textarea name="reason" maxlength="1000" placeholder="Share what your admin needs to know."></textarea></label><p class="hint">Dates count as calendar days. Pending requests reserve your balance. You can cancel while the request is pending.</p><button type="submit" class="primary">Submit request</button><p class="error-text" role="alert"></p></form>');}
function inviteDialog(){
 show('Bring your team together.','<form id="invite-form" class="form-stack"><label>Staff name<input name="name" maxlength="100" required></label><label>Email address<input type="email" name="email" required maxlength="254"></label><label>Department<select name="department">'+company().settings.departments.map(d=>'<option>'+e(d)+'</option>').join('')+'</select></label><label>Access level<select name="role"><option value="staff">Staff — own shifts & leave</option>'+(member().role==='owner'?'<option value="admin">Company admin — manage team & approvals</option>':'')+'</select></label><div class="notice info">After saving, share the ShiftMV sign-in link with this person. They must create and confirm an account with the exact email above. This does not send an email.</div><button type="submit" class="primary">Prepare invitation</button><p class="error-text" role="alert"></p></form>');
}
function editMember(id){
 const m=scoped('members').find(m=>m.user_id===id);
 show('Edit team member','<form id="member-form" class="form-stack"><input type="hidden" name="uid" value="'+e(id)+'"><label>Name<input name="name" required maxlength="100" value="'+e(m.full_name)+'"></label><label>Department<input name="department" required maxlength="100" value="'+e(m.department)+'"></label><label>Role<select name="role"><option value="staff" '+(m.role==='staff'?'selected':'')+'>Staff</option>'+(member().role==='owner'?'<option value="admin" '+(m.role==='admin'?'selected':'')+'>Company admin</option>':'')+'</select></label><label>Status<select name="active"><option value="true" '+(m.active?'selected':'')+'>Active</option><option value="false" '+(!m.active?'selected':'')+'>Suspended — remove company access</option></select></label><p class="hint">Suspension blocks company access. Existing records stay in the workspace.</p><button type="submit" class="primary">Save member</button><p class="error-text" role="alert"></p></form>');
}
function exportRoster(){
 const rows=[['Company','Employee','Department','Date','Shift','Start (Maldives)','End (Maldives)','Hours'],...shifts().filter(s=>s.day>=week&&s.day<=addDays(week,6)).map(s=>[company().name,person(s.user_id),scoped('members').find(m=>m.user_id===s.user_id)?.department,s.day,s.label,time(s.start_time),time(s.end_time),shiftHours(s)])];
 const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='ShiftMV-'+week+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function signOut(){if(demo){location.replace('dashboard.html');return;}if(!demo&&client){await Promise.race([touch(true),new Promise(resolve=>setTimeout(resolve,2000))]);const {error}=await client.auth.signOut();if(error)throw error;}generation++;db=null;demo=false;uid=null;cid=null;authMode='login';loadError='';close();history.replaceState(null,'',location.pathname);auth();}
document.addEventListener('change',event=>{
 const el=event.target;
 if(el.name==='geo'){
  const group=$('.site-fields');group.hidden=!el.checked;
  for(const input of group.querySelectorAll('input'))input.disabled=!el.checked;
 }
 if(el.id==='company-switch'){cid=el.value;jumpToToday();page='overview';render();window.scrollTo(0,0);}
 if(el.id==='demo-role'&&demo){
  const next=el.value==='staff'?'person-1':el.value==='peer'?'person-2':'person-0';
  const access=db.members.filter(m=>m.user_id===next&&m.active);
  if(!access.length){el.value=manager()?'admin':'staff';notify('No active sample profile for this view.');return;}
  uid=next;if(!member())cid=access[0].company_id;
  page='overview';render();
 }
 if(el.id==='shift-pattern'&&el.value!==''){const p=company().settings.shiftPatterns[Number(el.value)],f=$('#shift-form');f.elements.label.value=p.name;f.elements.start.value=p.start;f.elements.end.value=p.end;}
});
document.addEventListener('click',async event=>{
 const b=event.target.closest('button');if(!b)return;
 try{
 if(b.dataset.step){
  const shift=b.closest('article')?.querySelector('select')?.value;
  if(b.dataset.step==='offer'&&!shift)throw Error('Select a return shift.');
  await swapAction(b.dataset.step,b.dataset.swap,shift||null,null,b.closest('article'));return;
 }
 if(b.dataset.punch){if(!busy)await punch(b.dataset.id,b.dataset.punch,Number(b.dataset.version));return;}
 if(b.dataset.logWeek){openAttendance(addDays(logWeek,7*Number(b.dataset.logWeek)));return;}
 if(b.dataset.planMode){previewRoster(b.dataset.planMode==='rebuild');return;}
 if(b.dataset.demo){startDemo(b.dataset.demo);return;}
 if(b.dataset.auth){authMode=b.dataset.auth;auth();return;}
 if(b.dataset.page){
  page=b.dataset.page;
  if(!manager()&&['team','settings'].includes(page))page='overview';
  render();window.scrollTo(0,0);return;
 }
 if(b.dataset.rosterIndex!==undefined){
  dayIndex=Number(b.dataset.rosterIndex);
  render();document.querySelector('[data-roster-index="'+dayIndex+'"]')?.focus({preventScroll:true});return;
 }
 if(b.dataset.week){week=addDays(week,Number(b.dataset.week)*7);render();return;}
 if(b.dataset.shiftUser){shiftDialog(b.dataset.shiftUser,b.dataset.shiftDay);return;}
 if(b.dataset.editMember){editMember(b.dataset.editMember);return;}
 if(b.dataset.review){
  const l=scoped('leaves').find(l=>l.id===b.dataset.review),decision=b.dataset.decision;
  if(!manager()||!l||l.user_id===uid||l.status!=='pending')throw Error('This request is unavailable.');
  let cover='';
  if(decision!=='rejected'){
   const settings=company().settings;
   const impact=assessLeave({cid,request:l,members:team(),shifts:shifts(),leaves:ownLeaves(),weeklyHours:settings.weeklyHours,rules:settings.autoRoster||defaultRules(),asOf:today()});
   cover=coveragePanel(impact,person,fmtDay,!!settings.autoRoster);
   modal.classList.add('plan-dialog');
   if(decision==='check'){
    show('Cover for '+person(l.user_id),cover+'<div class="form-actions"><button data-action="close">Close</button><button class="primary" data-review="'+e(l.id)+'" data-decision="approved">Review approval</button></div>');
    return;
   }
  }
  show(decision==='approved'?'Approve this time off?':'Decline this request?','<form id="review-form" class="form-stack"><input type="hidden" name="request_id" value="'+e(l.id)+'"><input type="hidden" name="decision" value="'+decision+'"><p>'+e(person(l.user_id))+' · '+fmtDay(l.starts_on)+' – '+fmtDay(l.ends_on)+'</p>'+cover+'<label>Note to staff<textarea name="note" maxlength="1000" '+(decision==='rejected'?'required':'')+'></textarea></label><button type="submit" class="primary">Confirm '+(decision==='approved'?'approval':'decline')+'</button><p class="error-text" role="alert"></p></form>');return;
 }
 if(b.dataset.cancelLeave){const id=b.dataset.cancelLeave;show('Cancel your request?','<p>Your reserved leave days will become available again.</p><div class="form-actions"><button data-action="close">Keep request</button><button class="danger" data-confirm-cancel="'+e(id)+'">Cancel request</button></div>');return;}
 if(b.dataset.confirmCancel){await mutation('cancel_leave',{request_id:b.dataset.confirmCancel},()=>{const l=db.leaves.find(l=>l.id===b.dataset.confirmCancel);if(l.status!=='pending'||l.user_id!==uid)throw Error('Only your pending requests can be cancelled.');l.status='cancelled';});return;}
 if(b.dataset.revoke){const id=b.dataset.revoke;await mutation('revoke_invitation',{invitation_id:id},()=>{db.invitations=db.invitations.filter(i=>i.id!==id);});return;}
 if(b.dataset.deleteShift){const id=b.dataset.deleteShift;await mutation('delete_shift',{shift_id:id,expected_version:Number(b.dataset.version)},()=>{if(shifts().some(s=>s.id===id&&s.checked_in_at))throw Error('Shifts with recorded attendance cannot be removed.');db.shifts=db.shifts.filter(s=>s.id!==id);});return;}
 switch(b.dataset.action){
 case 'monthly':if(manager())reportDialog(toolsContext(),show,modal);break;
 case 'workplace':{
  const f=b.closest('form');b.disabled=true;
  try{
   const p=await locate();if(!f.isConnected)return;
   f.elements.lat.value=p.latitude.toFixed(6);f.elements.lon.value=p.longitude.toFixed(6);
   notify('Workplace coordinates filled. Save the attendance rules to apply.');
  }finally{b.disabled=false;}
  break;
 }
 case 'inbox':show('Notifications',inbox(toolsContext()));break;
 case 'swaps':show('Shift swaps',swapsPanel(toolsContext()));break;
 case 'read-alerts':{
  const alerts=toolsContext().alerts.filter(n=>!n.seen);
  await mutation('shiftmv_read_alerts',{cid,ids:alerts.map(n=>n.id)},()=>alerts.forEach(n=>n.seen=true));break;
 }
 case 'activity':await viewActivity();break;
 case 'subscriptions':await viewSubscriptions();break;
 case 'attendance':openAttendance(page==='roster'?week:monday());break;
 case 'close':close();break;
 case 'signout':await signOut();break;
 case 'refresh':if(demo){try{const saved=JSON.parse(localStorage.getItem(key));if(saved)db=saved;}catch{throw Error('Could not read this browser’s demo data.');}}else await refresh();render();notify(demo?'Demo data refreshed':'Workspace refreshed');break;
 case 'accept':if(demo){notify('Invitations connect real accounts after cloud setup.');break;}await call('accept_invitations');await refresh();render();notify(db.companies.length?'Company access refreshed':'No invitations for this verified email yet.');break;
 case 'new-company':show('Create a company workspace',createCompanyForm());break;
 case 'new-shift':shiftDialog(undefined,matchMedia('(max-width: 900px)').matches&&page==='roster'?addDays(week,dayIndex):undefined);break;
 case 'copy-monday':copyHours();syncMinimum($('#settings-form'));break;
 case 'preview-roster':previewRoster();break;
 case 'roster-settings':if(manager()){close();page='settings';render();$('#auto-rules').scrollIntoView({block:'start'});}break;
 case 'request-leave':requestLeave();break;
 case 'invite':inviteDialog();break;
 case 'this-week':jumpToToday();render();break;
 case 'export':exportRoster();break;
 case 'add-pattern':if(document.querySelectorAll('.pattern').length>=10){notify('Up to 10 shift patterns per company.');break;}$('#patterns').insertAdjacentHTML('beforeend',patternFields({name:'New shift',start:'09:00',end:'17:00'}));break;
 case 'remove-pattern':if(document.querySelectorAll('.pattern').length>1)b.closest('.pattern').remove();else notify('Keep at least one shift pattern.');break;
 }
 }catch(error){notify(error.message);}
});
document.addEventListener('submit',async event=>{
 const f=event.target;if(!(f instanceof HTMLFormElement))return;event.preventDefault();
 const values=Object.fromEntries(new FormData(f));const v=values;
 try{
 if(f.id==='new-swap'){await swapAction('request',null,v.shift_id,v.partner,f);return;}
 if(f.id==='checkout-form'){await punch(f.dataset.id,'out',Number(f.dataset.version),f);return;}
 if(f.id==='apply-plan'){await savePlan(f);return;}
 if(f.id==='auth-form'){
  if(!client)return;
  const button=f.querySelector('button[type=submit]');button.disabled=true;
  try{
   let result;
   if(authMode==='login')result=await client.auth.signInWithPassword({email:v.email,password:v.password});
   if(authMode==='signup')result=await client.auth.signUp({email:v.email,password:v.password,options:{emailRedirectTo:new URL('dashboard.html',location.href).href}});
   if(authMode==='reset')result=await client.auth.resetPasswordForEmail(v.email,{redirectTo:new URL('dashboard.html',location.href).href});
   if(authMode==='password')result=await client.auth.updateUser({password:v.password});
   if(result?.error)throw result.error;
   if(authMode==='reset'){notify('If that account exists, check its inbox for a reset link.');authMode='login';auth();return;}
   if(authMode==='password'){recovering=false;authMode='login';await refresh();render();notify('Password updated');return;}
   if(authMode==='signup'&&!result.data.session){notify('Check your email to confirm your account, then sign in.');authMode='login';auth();return;}
   generation++;demo=false;await call('accept_invitations');await refresh();render();
  }finally{button.disabled=false;}
  return;
 }
 if(f.id==='company-form'){
  await mutation('create_company',{company_name:v.name.trim(),person_name:v.person.trim(),company_industry:v.industry},()=>{const id=crypto.randomUUID();db.companies.push({id,name:v.name.trim(),industry:v.industry,settings:structuredClone(defaults),version:1});db.members.push({company_id:id,user_id:uid,role:'owner',full_name:v.person.trim(),department:'Operations',active:true});cid=id;noteActivity('Company workspace created');},f);return;
 }
 if(f.id==='shift-form'){
  const user=f.elements.user.value,day=v.day,start=v.start,end=v.end;
  if(start===end)throw Error('Start and end must differ.');
  await mutation('save_shift',{cid,uid:user,shift_day:day,begins:start,ends:end,shift_label:v.label.trim(),expected_version:Number(v.version)},()=>{
   const draft={company_id:cid,user_id:user,day,start_time:start,end_time:end,label:v.label.trim(),version:1};
   if(scoped('leaves').some(l=>l.user_id===user&&l.status==='approved'&&shiftOverlapsLeave(draft,l)))throw Error('Employee has approved leave.');
   const startMs=new Date(day+'T'+start+':00Z').getTime(),endMs=startMs+shiftHours(draft)*3600000;
   if(scoped('shifts').some(s=>{if(s.user_id!==user||s.day===day)return false;const a=new Date(s.day+'T'+time(s.start_time)+':00Z').getTime();return a<endMs&&a+shiftHours(s)*3600000>startMs;}))throw Error('This overlaps another shift.');
   const old=db.shifts.find(s=>s.company_id===cid&&s.user_id===user&&s.day===day);
   if(old?.checked_in_at)throw Error('Shifts with recorded attendance cannot be edited.');
   if(old){if(old.version!==Number(v.version))throw Error('Shift changed. Refresh first.');Object.assign(old,draft,{version:old.version+1});}
   else db.shifts.push({...draft,id:crypto.randomUUID()});
   noteActivity('Roster assignment saved');
  },f);return;
 }
 if(f.id==='leave-form'){
  checkLeave(scoped('leaves'),uid,v.kind,v.first,v.last,company().settings);
  await mutation('submit_leave',{cid,leave_kind:v.kind,first_day:v.first,last_day:v.last,leave_reason:v.reason.trim()},()=>{db.leaves.unshift({id:crypto.randomUUID(),company_id:cid,user_id:uid,kind:v.kind,starts_on:v.first,ends_on:v.last,reason:v.reason.trim(),status:'pending',decision_note:'',created_at:new Date().toISOString()});noteActivity('Leave request submitted');},f);return;
 }
 if(f.id==='review-form'){
  await mutation('review_leave',{request_id:v.request_id,decision:v.decision,note:v.note.trim()},()=>{
   const l=db.leaves.find(l=>l.id===v.request_id);
   if(l.status!=='pending')throw Error('This request was already processed.');
   if(l.user_id===uid)throw Error('Another company admin must review your request.');
   l.status=v.decision;l.decision_note=v.note.trim();l.reviewed_by=uid;l.reviewed_at=new Date().toISOString();
   if(v.decision==='approved'&&scoped('shifts').some(s=>s.checked_in_at&&s.user_id===l.user_id&&shiftOverlapsLeave(s,l)))throw Error('Leave overlaps a shift with recorded attendance.');
   if(v.decision==='approved')db.shifts=db.shifts.filter(s=>!(s.company_id===cid&&s.user_id===l.user_id&&shiftOverlapsLeave(s,l)));
   noteActivity('Leave request '+v.decision);
  },f);return;
 }
 if(f.id==='invite-form'){
  await mutation('invite_member',{cid,mail:v.email.trim(),person_name:v.name.trim(),member_department:v.department,member_role:v.role},()=>{
   db.invitations=db.invitations.filter(i=>!(i.company_id===cid&&i.email===v.email.toLowerCase().trim()));
   db.invitations.push({id:crypto.randomUUID(),company_id:cid,email:v.email.toLowerCase().trim(),full_name:v.name.trim(),department:v.department,role:v.role,expires_at:new Date(Date.now()+604800000).toISOString()});noteActivity('Staff invitation prepared');
  },f);return;
 }
 if(f.id==='member-form'){
  await mutation('update_member',{cid,uid:v.uid,person_name:v.name.trim(),member_department:v.department.trim(),new_role:v.role,enabled:v.active==='true'},()=>{const m=db.members.find(m=>m.company_id===cid&&m.user_id===v.uid);Object.assign(m,{full_name:v.name.trim(),department:v.department.trim(),role:v.role,active:v.active==='true'});noteActivity('Team member updated');},f);return;
 }
 if(f.id==='settings-form'){
  const departments=v.departments.split('\n').map(x=>x.trim()).filter(Boolean);
  if(!departments.length||departments.length>30||departments.some(d=>d.length>100))throw Error('Add 1–30 departments, up to 100 characters each.');
  const patterns=[...document.querySelectorAll('.pattern')].map(p=>({name:p.querySelector('.pattern-name').value.trim(),start:p.querySelector('.pattern-start').value,end:p.querySelector('.pattern-end').value}));
  if(patterns.some(p=>!p.name||p.start===p.end))throw Error('Every shift needs a name and different start and end times.');
  const config={attendance:readAttendance(f,company().settings.attendance),staffCount:readStaffCount(f),autoRoster:readRules(f,company().settings.autoRoster),weeklyHours:Number(v.weeklyHours),annualDays:Number(v.annualDays),sickDays:Number(v.sickDays),noticeDays:Number(v.noticeDays),departments,shiftPatterns:patterns,requirements:v.requirements.trim()};
  await mutation('update_company',{cid,company_name:v.name.trim(),company_industry:v.industry.trim(),config,expected_version:company().version},()=>{Object.assign(company(),{name:v.name.trim(),industry:v.industry.trim(),settings:config,version:company().version+1});noteActivity('Company settings updated');},f);return;
 }
 }catch(error){formError(f,error);f.querySelector('.error-text')?.scrollIntoView({block:'nearest'});}
});
async function boot(){
 const requestedDemo=new URLSearchParams(location.search).get('demo');
 if(requestedDemo){startDemo(requestedDemo);return;}
 try{
  client=await connect();
  if(!client){auth();return;}
  client.auth.onAuthStateChange((event,session)=>{
   if(demo)return;
   if(event==='SIGNED_IN'&&uid&&session?.user?.id!==uid){close();location.reload();return;}
   if(event==='PASSWORD_RECOVERY'){close();recovering=true;authMode='password';auth();}
   if(event==='SIGNED_OUT'){close();openedSubscriptions=false;activityOpened=false;lastTouch='';generation++;db=null;uid=null;cid=null;authMode='login';auth();}
  });
  const {data:{session},error}=await client.auth.getSession();if(error)throw error;
  if(session&&!recovering){await call('accept_invitations');await refresh();render();}else if(!recovering)auth();
 }catch(error){
  if(!client)connectionNotice=error.code==='SETUP_PENDING'?error.message:'We couldn’t connect to ShiftMV. Check your connection and try again.';
  auth();
  if(client)notify('Could not open cloud workspace: '+error.message);
 }
}
setInterval(async()=>{
 if(demo||!db||!client||busy||refreshing||modal.open||page==='settings'||document.hidden)return;
 refreshing=true;
 try{await refresh();render();}catch(error){loadError='Cloud refresh failed. Your displayed data may be out of date. Use Refresh to retry.';render();}
 finally{refreshing=false;}
},30000);
window.addEventListener('offline',()=>{if(!demo&&db){loadError='You’re offline. Cloud changes require a connection.';render();}});
window.addEventListener('online',async()=>{if(!demo&&db){try{await refresh();render();}catch{notify('Could not refresh. Please try again.');}}});
boot();
