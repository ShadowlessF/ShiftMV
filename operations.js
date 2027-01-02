import {today,addDays,shiftHours,escapeHtml as e} from './core.js';
import {workbook} from './workbook.js';

export const defaults={geo:false,lat:null,lon:null,radius:150,grace:5,reminder:15};
export function startAt(s){return Date.parse(s.day+'T'+s.start_time.slice(0,5)+':00+05:00');}
export function endAt(s){return startAt(s)+shiftHours(s)*3600000;}
const local=stamp=>stamp?new Date(Date.parse(stamp)+18000000).toISOString().slice(0,16).replace('T',' '):'';
const round=n=>Math.round(n*100)/100;
const length=ms=>Math.max(0,Math.floor(ms/60000));
export function audit(s,rules=defaults,now=Date.now()){
 const start=startAt(s),end=endAt(s),inside=Date.parse(s.checked_in_at),out=Date.parse(s.checked_out_at);
 const grace=s.attendance_grace??rules.grace??5;
 const late=Number.isFinite(inside)?length(inside-start):0;
 const early=Number.isFinite(out)?length(end-out):0;
 const present=Number.isFinite(inside)&&!Number.isFinite(out);
 const missed=present&&now>=end+(rules.reminder??15)*60000;
 const absent=!Number.isFinite(inside)&&now>=end;
 const due=!Number.isFinite(inside)&&!absent&&length(now-start)>grace;
 const flags=[];
 if(late>grace)flags.push('Late '+late+' min');
 if(early>grace)flags.push('Left early '+early+' min');
 if(due)flags.push('Check-in overdue');
 if(missed)flags.push('Missed check-out');
 if(absent)flags.push('Absent');
 const state=absent?'Absent':present?'Present':Number.isFinite(out)?'Complete':now<start?'Scheduled':'Awaiting check-in';
 return {late:late>grace?late:0,early:early>grace?early:0,due,absent,present,missed,state,flags,
  minutes:Number.isFinite(out)&&Number.isFinite(inside)?length(out-inside):0};
}
export function exceptionTags(s,rules){
 const a=audit(s,rules);
 return a.flags.map(flag=>'<span class="tag pending">'+flag+'</span>').join(' ')+(s.site_verified?' <span class="tag approved">Location verified</span>':'');
}
export function locationSettings(settings,ready){
 const r={...defaults,...settings.attendance};
 return `<section class="panel"><div class="panel-head"><h2>Attendance rules</h2></div>
 <div class="panel-body form-stack"><div class="form-row">
 <label>Late / early grace (minutes)<input name="grace" required type="number" min="0" max="120" value="${e(r.grace)}"></label>
 <label>Missed check-out alert after (minutes)<input name="reminder" required type="number" min="0" max="240" value="${e(r.reminder)}"></label></div>
 <p class="hint">Late arrivals and early departures are flagged after the grace period. An open shift triggers an in-app alert after the scheduled end plus the reminder time.</p>
 <label class="row"><input type="checkbox" name="geo" style="width:auto" ${r.geo?'checked':''} ${ready?'':'disabled'}>Verify workplace location at check-in</label>
 <p class="hint">${ready?'Set the workplace coordinates below. Staff grant location access when checking in. Only the verification result is saved.':'Install the staff tools update in Supabase before enabling location checks.'}</p>
 <div class="site-fields form-stack" ${r.geo?'':'hidden'}>
 <button data-action="workplace" type="button">Use my current location</button>
 <div class="form-row"><label>Latitude<input name="lat" type="number" min="-90" max="90" step="any" value="${e(r.lat)}"></label>
 <label>Longitude<input name="lon" type="number" min="-180" max="180" step="any" value="${e(r.lon)}"></label></div>
 <label>Workplace radius (metres)<input name="radius" min="25" max="5000" type="number" value="${e(r.radius)}"></label>
 <small>Use your current location only while at the workplace.</small></div>
 <div class="form-actions"><button class="primary" type="submit">Save attendance rules</button></div></div></section>`;
}
export function readAttendance(form,old){
 const v=form.elements;
 const grace=Number(v.grace.value),reminder=Number(v.reminder.value);
 if(v.geo.disabled)return {...defaults,...old,grace,reminder};
 const geo=v.geo.checked,lat=v.lat.valueAsNumber,lon=v.lon.valueAsNumber,radius=v.radius.valueAsNumber;
 if(geo&&(!Number.isFinite(lat)||!Number.isFinite(lon)||!Number.isInteger(radius)))throw Error('Set a workplace latitude, longitude and radius.');
 return {grace,reminder,geo,lat:geo?lat:null,lon:geo?lon:null,radius:geo?radius:defaults.radius};
}
export function locate(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(Error('Location is unavailable. Use a supported browser over HTTPS.'));
  navigator.geolocation.getCurrentPosition(({coords})=>resolve({latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy}),
   ()=>reject(Error('Could not get location. Allow precise location for ShiftMV and retry.')),{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 });
}
export function verifyPosition(r,pos){
 if(!r.geo)return;
 const rad=n=>n*Math.PI/180;
 if(![r.lat,r.lon,r.radius,pos?.latitude,pos?.longitude,pos?.accuracy].every(Number.isFinite)||pos.accuracy>r.radius)throw Error('A more precise location is required. Please retry.');
 const h=Math.sin(rad(pos.latitude-r.lat)/2)**2+Math.cos(rad(r.lat))*Math.cos(rad(pos.latitude))*Math.sin(rad(pos.longitude-r.lon)/2)**2;
 if(12742000*Math.asin(Math.sqrt(Math.min(1,h)))>r.radius)throw Error('Outside the workplace radius. Move closer and retry.');
}
export function dashboard(ctx){
 const {staff,shifts,leaves,rules,person}=ctx,day=today(),now=Date.now();
 const rows=shifts.filter(s=>s.day===day||(s.day===addDays(day,-1)&&endAt(s)>Date.parse(day+'T00:00+05:00'))||(s.checked_in_at&&!s.checked_out_at))
  .map(s=>({s,a:audit(s,rules,now)}));
 const count=fn=>new Set(rows.filter(({a,s})=>fn(a,s)).map(({s})=>s.user_id)).size;
 const onLeave=staff.filter(m=>m.active&&leaves.some(l=>l.user_id===m.user_id&&l.status==='approved'&&l.starts_on<=day&&l.ends_on>=day));
 const items=[['Scheduled',count((a,s)=>s.day===day)],['Present',count(a=>a.present)],['Late',count(a=>a.late||a.due)],['Absent',count(a=>a.absent)],['On leave',onLeave.length]];
 const shown=rows.sort((a,b)=>b.a.flags.length-a.a.flags.length||startAt(a.s)-startAt(b.s));
 return `<section class="panel live-board"><div class="panel-head row between wrap"><div><h2>Live attendance</h2><p class="hint">${day} · Maldives · Includes overnight shifts</p></div>
 <button data-action="monthly">Monthly report</button></div>
 <div class="panel-body"><div class="live-counts">${items.map(([name,n])=>'<div><strong>'+n+'</strong><span>'+name+'</span></div>').join('')}</div>
 <p class="hint">Late includes overdue arrivals. Absent means the shift ended without a check-in. Counts can overlap.</p>
 <details id="daily-detail"><summary>Today’s team and exceptions</summary>
 ${shown.map(({s,a})=>'<div class="ops-line"><strong>'+e(person(s.user_id))+'</strong><small>'+e(s.day)+' · '+e(s.start_time.slice(0,5))+'–'+e(s.end_time.slice(0,5))+' · '+a.state+'</small><div>'+exceptionTags(s,rules)+'</div></div>').join('')}
 ${onLeave.map(m=>'<div class="ops-line"><strong>'+e(m.full_name)+'</strong><span class="tag">On leave</span></div>').join('')}
 ${!shown.length&&!onLeave.length?'<p class="hint">No shifts or approved leave today.</p>':''}</details></div></section>`;
}
export function monthly(ctx,month){
 const rows=ctx.shifts.filter(s=>s.day.slice(0,7)===month).sort((a,b)=>startAt(a)-startAt(b));
 const summary=[['Team member','Shifts','Scheduled h','Worked h','Late','Left early','Absent','Missed out','Leave days']];
 const detail=[['Team member','Shift date','Label','Start','End','Check-in','Check-out','Worked h','Status','Late min','Early min','Missed out','Location']];
 const totals=new Map();
 for(const m of ctx.staff){
  const days=new Set();
  for(const l of ctx.leaves.filter(l=>l.user_id===m.user_id&&l.status==='approved'&&l.starts_on.slice(0,7)<=month&&l.ends_on.slice(0,7)>=month)){
   for(let d=l.starts_on;d<=l.ends_on;d=addDays(d,1))if(d.startsWith(month))days.add(d);
  }
  if(m.active||days.size||rows.some(s=>s.user_id===m.user_id))totals.set(m.user_id,[m.full_name,0,0,0,0,0,0,0,days.size]);
 }
 for(const s of rows){
  const a=audit(s,ctx.rules),t=totals.get(s.user_id);
  if(!t)continue;
  t[1]++;t[2]+=shiftHours(s);t[3]+=a.minutes;t[4]+=Number(!!a.late);t[5]+=Number(!!a.early);t[6]+=Number(a.absent);t[7]+=Number(a.missed);
  detail.push([t[0],s.day,s.label,s.start_time.slice(0,5),s.end_time.slice(0,5),local(s.checked_in_at),local(s.checked_out_at),s.checked_out_at?round(a.minutes/60):'',a.state,a.late,a.early,a.missed?'Yes':'No',s.site_verified?'Verified':'—']);
 }
 for(const t of totals.values()){t[2]=round(t[2]);t[3]=round(t[3]/60);summary.push(t);}
 return {summary,detail};
}
export function reportDialog(ctx,show,modal){
 let month=today().slice(0,7);
 const min=(new Date().getFullYear()-1)+'-01';
 const html=()=>`<div class="form-stack monthly"><div class="row between wrap"><label>Report month<input id="month" type="month" min="${min}" max="${today().slice(0,7)}" value="${month}"></label>
  <button class="primary" id="excel">Download Excel</button></div>
  <p class="hint">${e(ctx.name)} · Maldives time. Shifts count by start date. Worked hours include only completed shifts, before break deductions.</p><div id="report-rows"></div></div>`;
 show('Monthly attendance',html());
 const input=modal.querySelector('#month'),results=modal.querySelector('#report-rows'),button=modal.querySelector('#excel');
 function update(){
  month=input.value;
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<min||month>today().slice(0,7)){
   results.textContent='Choose a month from '+min+' through this month.';button.disabled=true;return;
  }
  button.disabled=false;
  const {summary,detail}=monthly(ctx,month);
  results.innerHTML=summary.slice(1).map(t=>'<div class="ops-line"><strong>'+e(t[0])+' · '+t[3]+'h worked</strong><small>'+t[1]+' shifts · '+t[2]+'h scheduled · '+t[8]+' days on leave</small><small>'+t[4]+' late · '+t[5]+' early departures · '+t[6]+' absent · '+t[7]+' missed check-outs</small></div>').join('')||'<p>No records this month.</p>';
  button.onclick=()=>{
   const file=workbook({Summary:summary,Shifts:detail,Report:[['Company','Month','Time zone'],[ctx.name,month,'Indian/Maldives']]});
   const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='ShiftMV-attendance-'+month+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
 }
 input.onchange=update;update();
}
