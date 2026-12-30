import {addDays,daysBetween,monday,shiftOverlapsLeave} from './core.js';

export const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
export function defaultRules(){
 return {maxShift:8,maxDays:6,rest:10,availability:{},
  days:weekdays.map(()=>({enabled:true,open:'06:00',close:'22:00',minimum:1}))};
}
export function validateRules(rules){
 const inRange=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
 const validTime=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);
 if(!inRange(rules.maxShift,1,12)||!inRange(rules.maxDays,1,7)||!inRange(rules.rest,0,24))
  throw Error('Use 1–12 hours per shift, 1–7 days per week and 0–24 hours of rest.');
 if(!Array.isArray(rules.days)||rules.days.length!==7)throw Error('Set hours for all seven days.');
 for(const [i,d] of rules.days.entries()){
  if(typeof d.enabled!=='boolean'||!validTime(d.open)||!validTime(d.close)||!inRange(d.minimum,1,100))
   throw Error('Check '+weekdays[i]+' hours and staffing (1–100).');
  const next=rules.days[(i+1)%7];
  if(d.enabled&&next.enabled&&d.close<=d.open&&d.close>next.open)
   throw Error(weekdays[i]+' closing overlaps the following opening. Adjust the hours.');
 }
 return rules;
}
export function availabilityFor(m,rules){
 const saved=rules.availability?.[m.user_id];
 return weekdays.map((_,i)=>Array.isArray(saved)?saved[i]===true:m.role==='staff');
}
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
const clock=n=>[Math.floor(n/60)%24,n%60].map(v=>String(v).padStart(2,'0')).join(':');
const offset=(week,day)=>(daysBetween(week,day)-1)*1440;
const span=(week,s)=>{
 const start=offset(week,s.day)+minutes(s.start_time);
 return {start,end:start+(minutes(s.end_time)-minutes(s.start_time)+1440)%1440};
};
function windows(week,rules,from){
 const result=[];
 rules.days.forEach((d,i)=>{
  if(!d.enabled||addDays(week,i)<from)return;
  const start=i*1440+minutes(d.open);
  const end=i*1440+minutes(d.close)+(d.close<=d.open?1440:0);
  result.push({start,end,minimum:d.minimum});
 });
 return result;
}
// Sweep assignment boundaries. Headcount changes at those exact minutes, even for partial manual shifts.
function shortages(window,blocks){
 const {start,end,minimum}=window;
 const events=new Map([[start,0],[end,0]]);
 function bump(at,n){events.set(at,(events.get(at)||0)+n);}
 for(const b of blocks){
  if(b.start>=end||b.end<=start)continue;
  bump(Math.max(b.start,start),1);bump(Math.min(b.end,end),-1);
 }
 const result=[];let last=start,count=0;
 for(const t of [...events.keys()].sort((a,b)=>a-b)){
  if(t>last&&count<minimum){
   const prev=result.at(-1);
   if(prev?.end===last&&prev.missing===minimum-count)prev.end=t;
   else result.push({start:last,end:t,missing:minimum-count});
  }
  last=t;count+=events.get(t);
 }
 return result;
}
export function planWeek({cid,week,members,shifts,leaves,weeklyHours,rules,from=week,rebuild=false,intervals=null}){
 validateRules(rules);
 const team=members.filter(m=>m.company_id===cid&&m.active);
 const people=new Map(team.map(m=>[m.user_id,{id:m.user_id,available:availabilityFor(m,rules),work:[],leave:[],minutes:0,days:0}]));
 const blocks=[],additions=[],gaps=[],removals=[];
 const date=n=>addDays(week,Math.floor(n/1440));
 const next=addDays(week,7);
 const stamp=(start,end)=>({day:date(start),start_time:clock(start),end_time:clock(end)});
 function record(id,start,end){
  const p=people.get(id);
  const block={start,end,day:date(start)};
  blocks.push(block);p.work.push(block);
  if(block.day>=week&&block.day<next){p.minutes+=end-start;p.days++;}
 }
 for(const s of shifts){
  if(s.company_id!==cid||!people.has(s.user_id)||s.day<addDays(week,-2)||s.day>addDays(week,13))continue;
  if(rebuild&&!s.checked_in_at&&s.day>=from&&s.day>=week&&s.day<next){removals.push(s);continue;}
  const b=span(week,s);record(s.user_id,b.start,b.end);
 }
 for(const l of leaves){
  if(l.company_id!==cid||l.status!=='approved'||!people.has(l.user_id))continue;
  people.get(l.user_id).leave.push({start:offset(week,l.starts_on),end:offset(week,l.ends_on)+1440});
 }
 const rest=rules.rest*60,cap=weeklyHours*60;
 function eligible(p,start,end){
  const day=date(start);
  if(day>=next||day<from)return false;
  if(!p.available[Math.floor(start/1440)%7]||!p.available[Math.floor((end-1)/1440)%7])return false;
  if(p.leave.some(l=>start<l.end&&end>l.start))return false;
  if(p.work.some(s=>day===s.day||(start<s.end+rest&&end+rest>s.start)))return false;
  return p.days<rules.maxDays&&p.minutes+end-start<=cap;
 }
 const openings=intervals??windows(week,rules,from);
 let required=0,uncovered=0;
 for(const window of openings){
  required+=(window.end-window.start)*window.minimum;
  // Join adjacent shortfalls at each staffing level, then divide the run into even-length shifts.
  const needs=shortages(window,blocks);
  for(let level=1;level<=window.minimum;level++){
   const runs=[];
   for(const gap of needs){
    if(gap.missing<level)continue;
    if(runs.at(-1)?.end===gap.start)runs.at(-1).end=gap.end;
    else runs.push({start:gap.start,end:gap.end});
   }
   for(const run of runs){
    const length=run.end-run.start;
    const parts=Math.ceil(length/Math.min(rules.maxShift*60,cap));
    for(let part=0;part<parts;part++){
     const start=run.start+Math.floor(length*part/parts);
     const end=run.start+Math.floor(length*(part+1)/parts);
     const candidates=[...people.values()].filter(p=>eligible(p,start,end));
     candidates.sort((a,b)=>a.minutes-b.minutes||a.days-b.days||
      a.available.filter(Boolean).length-b.available.filter(Boolean).length||a.id.localeCompare(b.id));
     if(!candidates.length)continue;
     const id=candidates[0].id;
     const label=date(start)!==date(end)&&clock(end)!=='00:00'?'Night':clock(start)<'12:00'?'Morning':'Evening';
     additions.push({company_id:cid,user_id:id,...stamp(start,end),label});
     record(id,start,end);
    }
   }
  }
  for(const gap of shortages(window,blocks)){
   uncovered+=(gap.end-gap.start)*gap.missing;
   gaps.push({...stamp(gap.start,gap.end),missing:gap.missing});
  }
 }
 additions.sort((a,b)=>(a.day+a.start_time).localeCompare(b.day+b.start_time));
 // Keep unchanged rows, including custom labels, IDs and versions.
 for(let i=additions.length-1;i>=0&&removals.length;i--){
  const a=additions[i];
  const same=removals.findIndex(s=>s.user_id===a.user_id&&s.day===a.day&&
   s.start_time.slice(0,5)===a.start_time&&s.end_time.slice(0,5)===a.end_time);
  if(same>=0){removals.splice(same,1);additions.splice(i,1);}
 }
 return {additions,removals,gaps,required,uncovered};
}

// Simulate the same removal as approval. Carry proposed work forward so a person
// cannot be counted twice or start Monday immediately after a Sunday night shift.
export function assessLeave({cid,members,shifts,leaves,weeklyHours,rules,request,asOf='0001-01-01'}){
 validateRules(rules);
 if(request.company_id!==cid)throw Error('Select a request from this company.');
 const ids=new Set(members.filter(m=>m.company_id===cid&&m.active).map(m=>m.user_id));
 const original=shifts.filter(s=>s.company_id===cid&&ids.has(s.user_id));
 const lost=original.filter(s=>s.user_id===request.user_id&&shiftOverlapsLeave(s,request));
 const kept=original.filter(s=>!lost.includes(s));
 const blocked=[...leaves,{...request,status:'approved'}];
 const intervals=[],suggestions=[],review=[];
 const first=monday(addDays(request.starts_on,-1));
 const last=addDays(request.ends_on,1);
 const openingRanges=[];
 for(let week=first;week<=last;week=addDays(week,7)){
  const from=offset(week,request.starts_on),until=offset(week,last);
  const withdrawn=lost.map(s=>span(week,s));
  const relevant=windows(week,rules,week).filter(w=>
   (w.start<until&&w.end>from)||withdrawn.some(b=>w.start<b.end&&w.end>b.start));
  if(!relevant.length)continue;
  const result=planWeek({cid,week,members,shifts:[...kept,...suggestions],leaves:blocked,
   weeklyHours,rules,intervals:relevant,from:asOf});
  suggestions.push(...result.additions);
  const blocks=rows=>rows.map(s=>({...span(week,s),id:s.user_id}));
  const before=blocks(original),after=blocks(kept),extra=blocks(suggestions);
  for(const w of relevant){
   openingRanges.push({start:w.start+offset(first,week),end:w.end+offset(first,week)});
   const edges=new Set([w.start,w.end]);
   for(const b of [...before,...extra]){
    if(b.start>w.start&&b.start<w.end)edges.add(b.start);
    if(b.end>w.start&&b.end<w.end)edges.add(b.end);
   }
   const times=[...edges].sort((a,b)=>a-b);
   for(let i=1;i<times.length;i++){
    const start=times[i-1],end=times[i];
    const on=b=>b.start<=start&&b.end>start;
    const scheduled=after.filter(on).length;
    const suggested=extra.filter(on).map(b=>b.id);
    intervals.push({day:addDays(week,Math.floor(start/1440)),start_time:clock(start),end_time:clock(end),
     duration:end-start,minimum:w.minimum,before:before.filter(on).length,scheduled,suggested,
     missing:Math.max(0,w.minimum-scheduled-suggested.length)});
   }
  }
 }
 for(const s of lost){
  const b=span(first,s);
  const covered=openingRanges.reduce((n,w)=>n+Math.max(0,Math.min(w.end,b.end)-Math.max(w.start,b.start)),0);
  if(covered<b.end-b.start)review.push(s);
 }
 const uncovered=intervals.reduce((n,r)=>n+r.duration*r.missing,0);
 return {lost,intervals,suggestions,review,uncovered};
}
