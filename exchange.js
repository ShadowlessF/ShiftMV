import {escapeHtml as e,shiftOverlapsLeave} from './core.js';
import {startAt,endAt,audit} from './operations.js';

const open=r=>['requested','confirm','pending'].includes(r.status);
const future=s=>s&&!s.checked_in_at&&startAt(s)>Date.now();
const label=s=>s.day+' · '+s.start_time.slice(0,5)+'–'+s.end_time.slice(0,5);
const forYou=(r,c)=>r.status==='requested'&&r.peer===c.uid||r.status==='confirm'&&r.requester===c.uid||r.status==='pending'&&c.manager;
const statusText={requested:'Waiting for colleague',confirm:'Return shift offered',pending:'Awaiting manager',approved:'Approved',declined:'Declined',expired:'Expired',cancelled:'Cancelled'};
const count=n=>n?' <span class="ops-count">'+n+'</span>':'';
const issues=c=>c.shifts.filter(s=>audit(s,c.rules).missed);
export function toolsBar(c){
 const overdue=issues(c);
 const unseen=c.alerts.filter(n=>!n.seen);
 const swaps=c.swaps.filter(r=>forYou(r,c));
 const missing=overdue.length?'<p class="notice">Missed check-out · '+overdue.slice(0,3).map(s=>e(c.person(s.user_id))+' ('+e(s.day)+')').join(', ')+(overdue.length>3?' and '+(overdue.length-3)+' more':'')+'</p>':'';
 return '<div class="ops-tools"><div class="row wrap"><button data-action="inbox">Notifications'+count(unseen.length+overdue.length)+'</button><button data-action="swaps">Shift swaps'+count(swaps.length)+'</button></div>'+missing+'</div>';
}
export function inbox(c){
 const missed=issues(c);
 const list=missed.map(s=>'<div class="ops-line"><span class="tag pending">Missed check-out</span><strong>'+e(c.person(s.user_id))+' · '+e(label(s))+'</strong><small>Still open. The staff member can check out from Overview.</small></div>').join('')+
 c.alerts.map(n=>'<div class="ops-line">'+(!n.seen?'<span class="tag approved">New</span>':'')+'<strong>'+e(n.message)+'</strong><small>'+e(c.relative(n.created_at))+'</small></div>').join('');
 return '<div class="form-stack">'+(!c.ready?'<p class="notice">Install the staff tools update for leave and roster notifications.</p>':'')+
 (c.alerts.some(n=>!n.seen)?'<button data-action="read-alerts">Mark all as read</button>':'')+
 '<div>'+(list||'<p class="hint">You’re up to date.</p>')+'</div><small>In-app updates · The latest 100 notifications are shown. Missed check-outs stay visible until closed.</small></div>';
}
function choices(c){
 const active=c.swaps.filter(open);
 return c.shifts.filter(s=>s.user_id===c.uid&&future(s)&&!active.some(r=>[r.offered,r.returned].includes(s.id))).sort((a,b)=>startAt(a)-startAt(b));
}
function chooseShift(c){
 return '<label>Your shift<select required name="shift_id"><option value="">Choose a shift</option>'+choices(c).map(s=>'<option value="'+e(s.id)+'">'+e(label(s)+' · '+s.label)+'</option>').join('')+'</select></label>';
}
const swapButton=(r,step,title)=>'<button type="button" data-step="'+step+'" data-swap="'+e(r.id)+'">'+title+'</button>';
export function swapsPanel(c){
 if(!c.ready)return '<p class="notice">Your platform owner needs to install the staff tools update in Supabase.</p>';
 const peers=c.peers.filter(p=>p.user_id!==c.uid);
 let top='';
 if(!c.manager){
  top=peers.length&&choices(c).length?'<form id="new-swap" class="form-stack">'+chooseShift(c)+'<label>Colleague<select name="partner" required><option value="">Choose a colleague</option>'+peers.map(p=>'<option value="'+e(p.user_id)+'">'+e(p.full_name)+'</option>').join('')+'</select></label><button class="primary" type="submit">Request swap</button></form>':'<p class="hint">To request a swap you need another active staff member and a future shift that is not already in a swap.</p>';
 }
 const name=id=>e(c.peers.find(m=>m.user_id===id)?.full_name||c.person(id));
 const list=c.swaps.map(r=>{
  let actions='';
  if(open(r)){
   if(r.requester===c.uid){
    if(r.status==='confirm')actions+=swapButton(r,'confirm','Send for approval');
    actions+=swapButton(r,'cancel','Cancel swap');
   }else if(r.peer===c.uid){
    if(r.status==='requested')actions+=chooseShift(c)+swapButton(r,'offer','Offer my shift');
    actions+=swapButton(r,'decline','Decline swap');
   }else if(c.manager&&r.status==='pending'){
    actions+=swapButton(r,'approve','Approve swap')+swapButton(r,'decline','Decline swap');
   }
  }
  return '<article class="ops-line"><span class="tag">'+e(statusText[r.status])+'</span><strong>'+name(r.requester)+' ⇄ '+name(r.peer)+'</strong><p>'+e(r.offer_text)+'</p><p>'+e(r.return_text||'Waiting for a return shift')+'</p><div class="row wrap">'+actions+'</div></article>';
 }).join('');
 return '<div class="form-stack swap-body"><p class="hint">A colleague offers a return shift, the requester confirms, then a manager reviews both assignments. Original shifts stay in place until approval.</p>'+top+'<div>'+(list||'<p class="hint">No swap requests yet.</p>')+'</div></div>';
}
export function demoAlerts(db,before,cid){
 db.alerts??=[];
 const send=(target,message)=>{
  const people=db.members.filter(m=>m.active&&m.company_id===cid&&(target?m.user_id===target:m.role!=='staff'));
  for(const m of people)db.alerts.unshift({company_id:cid,user_id:m.user_id,id:crypto.randomUUID(),created_at:new Date().toISOString(),message,seen:false});
 };
 const index=rows=>new Map(rows.filter(s=>s.company_id===cid).map(s=>[s.id,s]));
 const previous=index(before.shifts),current=index(db.shifts);
 for(const [id,s] of previous)if(!current.has(id))send(s.user_id,'Shift removed · '+label(s));
 for(const [id,s] of current){
  const prior=previous.get(id);
  if(!prior||label(prior)!==label(s)||prior.label!==s.label)send(s.user_id,(prior?'Shift changed':'New shift')+' · '+label(s));
 }
 const oldLeaves=index(before.leaves);
 for(const [id,l] of index(db.leaves))if(l.status!==oldLeaves.get(id)?.status){
  const pending=['pending','cancelled'].includes(l.status);
  const author=db.members.find(m=>m.company_id===cid&&m.user_id===l.user_id);
  send(pending?null:l.user_id,'Leave '+l.status+' · '+(pending?author.full_name+' · ':'')+l.starts_on);
 }
 const old=index(before.swaps||[]);
 for(const r of (db.swaps||[]).filter(r=>r.company_id===cid)){
  if(open(r)&&(!future(current.get(r.offered))||r.returned&&!future(current.get(r.returned))))r.status='expired';
  if(r.status===old.get(r.id)?.status)continue;
  const msg='Shift swap · '+statusText[r.status]+' · '+r.offer_text;
  send(r.requester,msg);send(r.peer,msg);if(r.status==='pending')send(null,msg);
 }
}
export function demoSwap(db,c,args){
 const {step,swap_id,shift_id,partner}=args;
 const mine=choices(c).find(s=>s.id===shift_id);
 const valid=id=>c.peers.some(p=>p.user_id===id);
 if(step==='request'&&mine&&!c.manager&&partner!==c.uid&&valid(partner)){
  db.swaps??=[];
  db.swaps.unshift({id:crypto.randomUUID(),company_id:c.cid,requester:c.uid,peer:partner,offered:mine.id,offer_text:label(mine),status:'requested'});return;
 }
 const r=c.swaps.find(r=>r.id===swap_id&&open(r));
 if(!r)throw Error('This swap is unavailable.');
 if(step==='cancel'&&r.requester===c.uid)r.status='cancelled';
 else if(step==='decline'&&(r.peer===c.uid||c.manager&&r.status==='pending'))r.status='declined';
 else if(step==='offer'&&r.peer===c.uid&&mine&&r.status==='requested')Object.assign(r,{returned:mine.id,return_text:label(mine),status:'confirm'});
 else if(step==='confirm'&&r.requester===c.uid&&r.status==='confirm')r.status='pending';
 else if(step==='approve'&&c.manager&&r.status==='pending'&&![r.requester,r.peer].includes(c.uid)){
  const a=c.shifts.find(s=>s.id===r.offered),b=c.shifts.find(s=>s.id===r.returned);
  if(!valid(r.requester)||!valid(r.peer)||!future(a)||!future(b))throw Error('Staff or shifts are no longer available.');
  const keep=db.shifts.filter(s=>s!==a&&s!==b);
  const moved=[{...a,user_id:b.user_id},{...b,user_id:a.user_id}];
  for(const s of moved){
   if(keep.some(x=>x.company_id===c.cid&&x.user_id===s.user_id&&(x.day===s.day||startAt(x)<endAt(s)&&startAt(s)<endAt(x))))throw Error('A staff member already has a conflicting shift.');
   if(c.leaves.some(l=>l.user_id===s.user_id&&l.status==='approved'&&shiftOverlapsLeave(s,l)))throw Error('A staff member has approved leave.');
   s.id=crypto.randomUUID();s.version=1;
  }
  db.shifts=keep.concat(moved);r.status='approved';
 }else throw Error('Check your shift selection and swap status.');
}
