import {exceptionTags} from './operations.js';
import {addDays,escapeHtml as e,shiftHours,today} from './core.js';

const open=s=>s.checked_in_at&&!s.checked_out_at;
const start=s=>Date.parse(s.day+'T'+s.start_time.slice(0,5)+':00+05:00');
const end=s=>start(s)+shiftHours(s)*3600000;
const date=d=>new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',day:'numeric',month:'short'}).format(new Date(d+'T12:00:00Z'));
const clock=stamp=>new Intl.DateTimeFormat('en-GB',{timeZone:'Indian/Maldives',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(stamp));
const dayOf=stamp=>new Intl.DateTimeFormat('en-CA',{timeZone:'Indian/Maldives'}).format(new Date(stamp));
const actual=(s,t)=>clock(t)+(dayOf(t)===s.day?'':' ('+date(dayOf(t))+')');
const scheduled=s=>date(s.day)+' · '+s.start_time.slice(0,5)+'–'+s.end_time.slice(0,5)+(s.end_time<s.start_time?' (+1 day)':'');
function elapsed(ms){
 const minutes=Math.max(0,Math.floor(ms/60000));
 return Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
}
function stamps(s,now){
 if(!s.checked_in_at)return '';
 const stop=s.checked_out_at?Date.parse(s.checked_out_at):now;
 return 'In '+actual(s,s.checked_in_at)+(s.checked_out_at?' · Out '+actual(s,s.checked_out_at):'')+' · '+elapsed(stop-Date.parse(s.checked_in_at));
}
export function shiftState(s,now){
 if(s.checked_out_at)return 'Complete';
 if(open(s))return 'Checked in';
 if(now<start(s))return 'Upcoming';
 if(now>=end(s))return 'No check-in';
 return 'Awaiting check-in';
}
export function currentShift(rows,uid,now){
 const mine=rows.filter(s=>s.user_id===uid).sort((a,b)=>start(a)-start(b));
 return mine.find(open)||mine.find(s=>start(s)<=now&&now<end(s))||
  mine.find(s=>s.day===today())||mine.find(s=>start(s)>now);
}
export function timeCard(rows,uid,manager,demo,now=Date.now(),rules={}){
 const s=currentShift(rows,uid,now);
 const ready=demo||!rows.length||'checked_in_at' in rows[0];
 const count=rows.filter(open).length;
 let title=manager?'Team attendance':'No upcoming shift';
 let detail=manager?count+' checked in now':'Your next assignment will appear here.';
 let action='';
 if(!ready){
  title='Attendance setup pending';
  detail=manager?'Install the ShiftMV attendance update in Supabase, then refresh.':'Ask your manager to enable attendance.';
 }else if(s){
  const state=shiftState(s,now);
  title=e(s.label)+' · '+scheduled(s);
  detail=stamps(s,now)||({Upcoming:'Check-in opens at the start of your shift.','No check-in':'Shift ended without a check-in.','Awaiting check-in':'Your shift has started.'}[state]);
  if(open(s))detail+=(now>=end(s)?' · Shift ended':' · Checked in');
  if(open(s)||state==='Awaiting check-in'||state==='Upcoming'){
   action='<button class="primary" data-punch="'+(open(s)?'out':'in')+'" data-id="'+e(s.id)+'" data-version="'+Number(s.version)+'" '+(state==='Upcoming'?'disabled':'')+'>'+(open(s)?'Check out':'Check in')+'</button>';
  }
 }
 return '<section class="panel punch-card" aria-label="Shift attendance">'+
  '<div class="punch-info"><span class="punch-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg></span><div><h2>'+title+'</h2><p class="hint">'+detail+'</p>'+(s&&ready?exceptionTags(s,rules)+(rules.geo&&!s.checked_in_at?'<p class="hint">Check-in uses your current location. Only the verification result is saved.</p>':''):'')+'</div></div>'+
  '<div class="punch-actions">'+action+(ready?'<button data-action="attendance">Attendance</button>':'')+'</div></section>';
}
export function attendanceLog(rows,week,person,manager,now=Date.now(),rules={}){
 const last=addDays(week,6);
 const list=rows.filter(s=>s.day>=week&&s.day<=last).sort((a,b)=>Number(!!open(b))-Number(!!open(a))||start(a)-start(b));
 const total=list.reduce((ms,s)=>s.checked_out_at?ms+Date.parse(s.checked_out_at)-Date.parse(s.checked_in_at):ms,0);
 const outside=rows.filter(s=>open(s)&&(s.day<week||s.day>last));
 function entry(s){
  const state=shiftState(s,now);
  return '<li><div class="row between wrap"><strong>'+e(manager?person(s.user_id):s.label)+'</strong><span class="tag '+(open(s)?'approved':state==='No check-in'?'pending':'')+'">'+state+'</span></div>'+
   '<p>'+scheduled(s)+(manager?' · '+e(s.label):'')+'</p>'+
   (s.checked_in_at?'<span class="actual-time">'+stamps(s,now)+'</span>':'')+'<div>'+exceptionTags(s,rules)+'</div></li>';
 }
 return '<div class="attendance-log"><div class="row between"><button data-log-week="-1" aria-label="Previous attendance week">‹</button><strong>'+date(week)+' – '+date(last)+' '+last.slice(0,4)+'</strong><button data-log-week="1" aria-label="Next attendance week">›</button></div>'+
  '<p class="hint">Maldives time · Grouped by shift start date</p>'+
  '<h3>'+elapsed(total)+' on completed shifts</h3>'+
  (list.length?'<ul>'+list.map(entry).join('')+'</ul>':'<p>No shifts this week.</p>')+
  (outside.length?'<h3>Still checked in from another week</h3><ul>'+outside.map(entry).join('')+'</ul>':'')+'</div>';
}
export function demoPunch(rows,uid,s,action,now=Date.now()){
 if(!rows.includes(s)||s.user_id!==uid)throw Error('Shift unavailable.');
 if(action==='in'){
  if(shiftState(s,now)!=='Awaiting check-in'||rows.some(r=>r.user_id===uid&&open(r)))throw Error('Check-in is unavailable for this shift.');
  s.checked_in_at=new Date(now).toISOString();
 }else if(action==='out'&&open(s)&&now>=Date.parse(s.checked_in_at)){
  s.checked_out_at=new Date(now).toISOString();
 }else throw Error('Check-out is unavailable for this shift.');
 s.version++;
}
