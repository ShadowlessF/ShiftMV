import {escapeHtml as e,today,addDays} from './core.js';

const labels={active:'Active',trial:'Trial',past_due:'Past due',cancelled:'Cancelled',expired:'Expired',unrecorded:'Unrecorded'};
const idPattern=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function subscriptionLink(access,setup){
 if(access==='allowed')return '<div class="subscription-entry"><span>Platform owner</span><button data-action="subscriptions">Subscriptions</button></div>';
 if(setup)return '<div class="subscription-entry"><span>Platform setup</span><button data-action="subscriptions">Subscription access</button></div>';
 return '';
}

// This script is run by the project operator, never by the browser.
// Only a validated UUID from auth.getUser() is interpolated, never URL parameters or an email.
export function bindReader(sql,id,activity=false){
 if(!idPattern.test(id)||!sql.includes('-- ACCOUNT_BINDING'))throw Error('Could not prepare the setup. Refresh and try again.');
 return sql.replace('-- ACCOUNT_BINDING',`do $grant_reader$
begin
 if not exists(select 1 from auth.users where id='${id}' and email_confirmed_at is not null)
  then raise exception 'Verify this ShiftMV account first'; end if;
 insert into public.${activity?'shiftmv_activity_reader':'shiftmv_subscription_reader'}(user_id) values('${id}');
end $grant_reader$;`)+"\nselect 'ShiftMV "+(activity?'activity':'subscription')+" access enabled' as result;";
}

export async function setupReader(body,user,activity=false){
 if(!user.email_confirmed_at||!user.email)throw Error('Confirm your ShiftMV email before setting up access.');
 const response=await fetch(activity?'./supabase/migrations/006_activity_logs.sql?v=2.8':'./supabase/migrations/005_subscriptions.sql?v=2.7',{cache:'no-store'});
 if(!response.ok)throw Error('The setup file is unavailable. Try again after refreshing.');
 const sql=bindReader(await response.text(),user.id,activity);
 const host=new URL(window.SHIFTMV_CONFIG.supabaseUrl).hostname.split('.')[0];
 if(!body.isConnected)return;
 body.innerHTML=`<div class="form-stack"><p>Grant read-only access to all company ${activity?'activity logs':'subscriptions'} to <strong>${e(user.email)}</strong>.</p>
 <p class="notice">Only continue if this is your own verified account and you control the Supabase project. Never run a script supplied by another user.</p>
 <ol><li>Copy the setup below.</li><li>Open the <a target="_blank" rel="noopener noreferrer" class="accent" href="https://supabase.com/dashboard/project/${e(host)}/sql/new">Supabase SQL Editor ↗</a>. Paste into a new query and run it once.</li><li>Return here and select Check access.</li></ol>
 <details><summary>Review setup</summary><textarea readonly aria-label="${activity?'Activity':'Subscription'} setup SQL"></textarea></details>
 <div class="row wrap"><button class="primary" id="copy-access">Copy setup</button><button id="check-access">Check access</button></div>
 <span class="hint" role="status"></span></div>`;
 const area=body.querySelector('textarea');
 area.value=sql;
 body.querySelector('#copy-access').onclick=async()=>{
  const status=body.querySelector('[role=status]');
  try{await navigator.clipboard.writeText(sql);status.textContent='Copied. Paste into a new Supabase query.';}
  catch{body.querySelector('details').open=true;area.focus();area.select();status.textContent='Copy the selected text manually.';}
 };
 body.querySelector('#check-access').onclick=()=>location.reload();
}
function report(body,rows){
 const start=today(),soon=addDays(start,7);
 const due=r=>['active','trial'].includes(r.status)&&r.expires_on>=start&&r.expires_on<=soon;
 const count=status=>rows.filter(r=>r.status===status).length;
 rows.sort((a,b)=>a.company_name.localeCompare(b.company_name));
 body.innerHTML=`<div class="form-stack">
  <p class="hint">All companies · Read-only · Based on records in Supabase. Payment collection is separate.</p>
  <div class="subscription-stats">${[[rows.length,'Companies'],[count('active'),'Active'],[rows.filter(due).length,'Expiring in 7 days'],[count('unrecorded'),'Unrecorded']].map(([n,label])=>'<div><strong>'+n+'</strong><small>'+label+'</small></div>').join('')}</div>
  <div class="form-row"><label>Search companies<input type="search" placeholder="Company name or ID"></label><label>Subscription status<select><option value="">All statuses</option><option value="due">Expiring in 7 days</option>${Object.entries(labels).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')}</select></label></div>
  <div class="row between"><span class="hint" role="status"></span><button id="reload-subscriptions">Refresh list</button></div><div class="subscription-list"></div>
 </div>`;
 const input=body.querySelector('input'),filter=body.querySelector('select');
 function update(){
  const search=input.value.trim().toLowerCase();
  const matches=rows.filter(r=>(r.company_name+' '+r.company_id).toLowerCase().includes(search)&&(!filter.value||(filter.value==='due'?due(r):r.status===filter.value)));
  body.querySelector('[role=status]').textContent=matches.length+' of '+rows.length+' companies';
  body.querySelector('.subscription-list').innerHTML=matches.map(r=>`<article>
    <div class="row between wrap"><strong>${e(r.company_name)}</strong><span class="tag ${r.status==='active'?'approved':due(r)||r.status==='past_due'?'pending':''}">${e(labels[r.status]||'Unknown')}</span></div>
    <p>${e(r.plan||'No plan recorded')} · ${r.expires_on?'Expires '+e(r.expires_on):'No expiry recorded'}</p>
    <small>Company ID · ${e(r.company_id)}</small>
   </article>`).join('')||'<p class="hint">'+(rows.length?'No companies match these filters.':'No companies have registered yet.')+'</p>';
 }
 input.oninput=update;filter.onchange=update;update();
}
export async function openSubscriptions({modal,show,access,user,call}){
 show('Subscriptions','<div class="subscription-body">Checking access…</div>');
 const body=modal.querySelector('.subscription-body');
 async function load(){
  body.textContent='Checking access…';
  try{
   if(access==='missing')return await setupReader(body,user);
   if(access!=='allowed')throw Error(access==='denied'?'This account does not have subscription access.':'Unable to verify access. Refresh and try again.');
   const rows=[];
   let after=null;
   while(body.isConnected&&modal.open){
    const batch=await call('list_shiftmv_subscriptions',{after_id:after});
    if(!Array.isArray(batch))throw Error('Unable to load subscriptions.');
    rows.push(...batch);
    if(!batch.length)break;
    const next=batch.at(-1).company_id;
    if(!idPattern.test(next)||next===after)throw Error('Unable to load the next page.');
    after=next;
   }
   if(!body.isConnected||!modal.open)return;
   report(body,rows);
   body.querySelector('#reload-subscriptions').onclick=load;
  }catch(error){body.textContent=error.message;}
 }
 await load();
}
