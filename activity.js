import {escapeHtml as e} from './core.js';
import {setupReader} from './subscriptions.js?v=2.8';

const names={login:'Signed in',logout:'Signed out',failed:'Failed login',changes:'Workspace change',checkin:'Checked in',checkout:'Checked out'};
const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const time=t=>t?fmt.format(new Date(t)):'—';
const matches=(words,query)=>words.join(' ').toLowerCase().includes(query);
const options=[['all','All events'],['login','Sign-ins'],['logout','Sign-outs'],['failed','Failed logins'],['attendance','Attendance'],['changes','Workspace changes']];

export function localActivity(company,members,shifts,activity){
 const member=id=>members.find(m=>m.user_id===id);
 const team=members.filter(m=>m.active).map(m=>({full_name:m.full_name,role:m.role,company:company.name}));
 const events=[];
 function add(actor,at,kind,detail){
  if(at)events.push({person:member(actor)?.full_name||'Workspace',role:member(actor)?.role,company:company.name,at,kind,detail});
 }
 for(const a of activity)add(a.actor_id,a.created_at,'changes',a.description);
 for(const s of shifts){
  add(s.user_id,s.checked_in_at,'checkin',s.label);
  add(s.user_id,s.checked_out_at,'checkout',s.label);
 }
 return {team,events:events.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)),companies:[]};
}

export async function openActivity({modal,show,user,access,setup,workspace,call,fallback,demo}){
 show('Activity logs','<div class="log-body">Checking access…</div>');
 const body=modal.querySelector('.log-body');
 if(setup&&access==='missing'){
  body.classList.add('subscription-body');
  try{await setupReader(body,user,true);}catch(err){body.textContent=err.message;}
  return;
 }
 const platform=access==='allowed'&&!demo;
 if(!platform&&!workspace){body.textContent='Activity access is restricted to authorized accounts.';return;}
 const local=demo||access==='missing';
 if(!local&&!['allowed','company'].includes(access)){body.textContent='Could not verify activity access. Refresh and try again.';return;}
 const scope=platform?'<label>Company<select id="log-company"><option value="">All companies</option></select></label>':'';
 const warning=demo?'Demo records only. Live sign-ins and online status are unavailable here.':local?'Showing recent company changes and attendance. Ask the platform owner to enable sign-in history.':'';
 body.innerHTML=`<div class="form-stack">
  ${warning?'<div class="notice info">'+warning+'</div>':''}
  <div class="log-tools">${scope}<label>Search logs<input id="log-search" type="search" placeholder="Name, company or event"></label>
  <button id="log-refresh" type="button">Refresh logs</button></div>
  <div class="log-tabs"><button aria-pressed="true" data-log="history">History</button><button aria-pressed="false" data-log="people">Team status</button></div>
  <label id="log-category">Event type<select>${options.map(([key,title])=>'<option value="'+key+'">'+title+'</option>').join('')}</select></label>
  <p class="hint" id="log-help"></p>
  <p role="status" id="log-count"></p>
  <div id="log-results"></div>
  <div class="row between" id="log-pages"><button data-log="newer">Newer</button><button data-log="older">Older</button></div>
 </div>`;
 const $=selector=>body.querySelector(selector),company=$('#log-company'),category=$('#log-category select'),search=$('#log-search');
 let data=null,people=false,cursor=null,history=[],version=0;
 const active=()=>modal.open&&body.isConnected;
 function draw(){
  const q=search.value.trim().toLowerCase();
  const items=people?data.team:data.events.slice(0,local?undefined:100);
  const rows=items.filter(r=>matches([r.company,r.full_name,r.person,r.role,r.device,r.detail,names[r.kind]],q));
  $('#log-category').hidden=people;
  $('#log-help').textContent=people?
   'Online means a visible workspace reported activity within 90 seconds. Times use Maldives time.':
   category.value==='failed'?'Incorrect password attempts for known members require the Supabase Password Verification Attempt hook. Multi-company failures are platform-only.':
   'Maldives time · Sign-in marks first workspace access per session. Sign-out records an explicit exit. Search filters the current page.';
  $('#log-count').textContent=people?(local?'':data.team.filter(r=>r.online).length+' online · ')+rows.length+' team members':rows.length+' events';
  $('#log-results').innerHTML=rows.map(r=>{
   if(people){
    const label=local?'Unavailable':r.online?'Online':'Offline';
    return `<article><div class="row between wrap"><strong>${e(r.full_name)}</strong><span class="tag ${r.online?'approved':''}">${label}</span></div>
     <small>${e(r.company)} · ${e(r.role)}</small><p>Last sign-in · ${time(r.last_login)}</p><small>Last seen · ${time(r.last_seen)}${r.device?' · '+e(r.device):''}</small></article>`;
   }
   const tone=r.kind==='failed'?'rejected':['login','checkin'].includes(r.kind)?'approved':'';
   return `<article><div class="row between wrap"><span class="tag ${tone}">${e(names[r.kind])}</span><small>${time(r.at)}</small></div>
    <p><strong>${e(r.person)}</strong>${r.role?' · '+e(r.role):''}</p><small>${e(r.company||'Platform')} · ${e(r.detail)}</small></article>`;
  }).join('')||'<p class="hint">No matching records.</p>';
  $('#log-pages').hidden=people||local||(!history.length&&data.events.length<=100);
  $('[data-log="newer"]').disabled=!history.length;
  $('[data-log="older"]').disabled=data.events.length<=100;
 }
 async function load(quiet=false){
  const request=++version;
  if(!quiet){data=null;$('#log-count').textContent='Loading…';$('#log-results').replaceChildren();$('#log-pages').hidden=true;}
  try{
   const key=category.value;
   const result=local?fallback():await call('shiftmv_activity_report',{workspace:platform?(company.value||null):workspace,category:key,until_at:cursor?.at||null,until_key:cursor?.key||null});
   if(!active()||request!==version)return;
   if(!Array.isArray(result?.events)||!Array.isArray(result?.team))throw Error('Could not load activity.');
   if(local&&key!=='all')result.events=result.events.filter(r=>key==='attendance'?['checkin','checkout'].includes(r.kind):r.kind===key);
   if(platform&&!company.value){
    company.innerHTML='<option value="">All companies</option>'+result.companies.map(c=>'<option value="'+e(c.id)+'">'+e(c.name)+'</option>').join('');
   }
   data=result;draw();
  }catch(error){
   if(!active()||request!==version)return;
   data=null;body.textContent='Could not load activity. '+error.message;
  }
 }
 const reset=()=>{cursor=null;history=[];return load();};
 if(company)company.onchange=reset;
 category.onchange=reset;
 search.oninput=()=>{if(data)draw();};
 $('#log-refresh').onclick=()=>load();
 body.onclick=event=>{
  const action=event.target.closest('[data-log]')?.dataset.log;
  if(!action||!data)return;
  if(action==='people'||action==='history'){
   people=action==='people';
   for(const tab of body.querySelectorAll('.log-tabs button'))tab.setAttribute('aria-pressed',String(tab.dataset.log===action));
   draw();return;
  }
  if(action==='older'){history.push(cursor);cursor=data.events[99];}
  else cursor=history.pop();
  modal.scrollTop=0;load();
 };
 if(!local){
  const timer=setInterval(()=>{
   if(!active())clearInterval(timer);
   else if(!document.hidden&&data&&!cursor&&!search.value)void load(true);
  },30000);
  modal.addEventListener('close',()=>clearInterval(timer),{once:true});
 }
 await load();
}
