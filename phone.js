import {escapeHtml as e,addDays,shiftHours} from './core.js';

const paths={
 overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 roster:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 14h2m4 0h2m-8 3h2',
 team:'M15 21v-2a6 5 0 0 0-12 0v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 4a4 4 0 0 1 0 7m1 4q5 1 5 6',
 leave:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l4 2',
 settings:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M11 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0'
};
export const icons=Object.fromEntries(Object.entries(paths).map(([key,d])=>[key,
 '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>']));
const hhmm=t=>t.slice(0,5);
const duration=n=>Number(n.toFixed(2))+'h';
function timeRange(s){
 const start=hhmm(s.start_time),end=hhmm(s.end_time);
 return start+'–'+end+(start>end&&end!=='00:00'?' (+1 day)':'');
}
function shiftBadge(s,leave,canEdit){
 const tone=leave?'away':!s?'free':s.start_time<'12:00'?'early':'late';
 const name=leave?'On leave':s?e(s.label):canEdit?'＋ Add shift':'Off';
 return '<span class="agenda-badge '+tone+'"><b>'+name+'</b>'+
  (s&&!leave?'<span>'+timeRange(s)+'</span>':'')+'</span>';
}
export function phoneRoster({days,index,team,shifts,leaves,manager,fmtDay,today,weeklyHours}){
 const week=shifts.filter(s=>days.includes(s.day));
 const records=team.map(m=>{
  const work=week.filter(s=>s.user_id===m.user_id);
  const hours=work.reduce((sum,s)=>sum+shiftHours(s),0);
  const absences=leaves.filter(l=>l.user_id===m.user_id&&l.status==='approved');
  return {m,hours,work,absences};
 });
 const dateLong=d=>fmtDay(d,{weekday:'long',day:'numeric',month:'long'});
 const heading=manager?'Daily roster':'My shifts';
 if(!manager){
  const mine=records[0];
  if(!mine)return '';
  return '<div class="phone-roster"><div class="agenda-title"><h2>'+heading+'</h2><strong>'+duration(mine.hours)+' this week</strong></div>'+
   days.map(d=>{
    const shift=mine.work.find(s=>s.day===d);
    const leave=mine.absences.find(l=>l.starts_on<=d&&l.ends_on>=d);
    return '<div class="personal-day agenda-row '+(d===today?'current':'')+'"><span><b>'+fmtDay(d,{weekday:'long'})+'</b><small>'+fmtDay(d)+(d===today?' · Today':'')+'</small></span>'+shiftBadge(shift,leave,false)+'</div>';
   }).join('')+'<button class="primary full-leave" data-action="request-leave">Request leave</button></div>';
 }
 const selected=days[index];
 const rows=records.map(({m,work,hours,absences})=>{
  const shift=work.find(s=>s.day===selected);
  const leave=absences.find(l=>l.starts_on<=selected&&l.ends_on>=selected);
  const previous=shifts.find(s=>s.user_id===m.user_id&&s.day===addDays(selected,-1)&&s.end_time<s.start_time&&hhmm(s.end_time)!=='00:00');
  const tag=leave?'div':'button';
  const attrs=leave?'':' data-shift-user="'+e(m.user_id)+'" data-shift-day="'+selected+'"';
  const html='<'+tag+' class="agenda-row"'+attrs+'><span class="agenda-person"><b>'+e(m.full_name)+'</b><small>'+e(m.department)+' · <span class="'+(hours>weeklyHours?'above-target':'')+'">'+duration(hours)+' this week</span></small>'+
   (previous?'<small class="overnight">Overnight until '+hhmm(previous.end_time)+'</small>':'')+'</span>'+shiftBadge(shift,leave,true)+'</'+tag+'>';
  return {html,shift,leave,order:previous?'00:00':shift?shift.start_time:leave?'z':'y'};
 });
 const strip=days.map((d,i)=>'<button aria-label="'+dateLong(d)+'" data-roster-index="'+i+'" aria-pressed="'+(index===i)+'" '+(d===today?'aria-current="date"':'')+'><span>'+fmtDay(d,{weekday:'short'}).slice(0,2)+'</span><b>'+Number(d.slice(-2))+'</b></button>').join('');
 return '<div class="phone-roster"><div class="week-strip" role="group" aria-label="Choose day">'+strip+'</div>'+
  '<div class="agenda-title" aria-live="polite"><h2>'+dateLong(selected)+'</h2><small>'+rows.filter(r=>r.shift).length+' starting · '+rows.filter(r=>r.leave).length+' on leave</small></div>'+
  rows.sort((a,b)=>a.order.localeCompare(b.order)).map(r=>r.html).join('')+'</div>';
}
