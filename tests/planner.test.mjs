import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planWeek, defaultRules, assessLeave} from '../planner.js';

const week='2027-01-04';
const members=['a','b','c','d'].map(user_id=>({company_id:'one',user_id,role:'staff',active:true}));
const day=(open='08:00',close='16:00',minimum=1)=>({enabled:true,open,close,minimum});
const shift=(user_id,day,start_time,end_time)=>({company_id:'one',user_id,day,start_time,end_time,label:'Manual'});
function plan(days,overrides={}){
 const rules={...defaultRules(),days:Array.from({length:7},(_,i)=>days[i]||{...day(),enabled:false}),...overrides.rules};
 return planWeek({cid:'one',week,members,shifts:[],leaves:[],weeklyHours:48,...overrides,rules});
}
test('two staff from opening to close, with a short Friday and a closed weekend',()=>{
 const result=plan([day('06:00','22:00',2),null,null,null,day('10:00','15:00')]);
 assert.equal(result.additions.length,5);
 assert.equal(result.gaps.length,0);
 assert.equal(result.required,37*60);
 assert.equal(result.additions.filter(s=>s.day===week&&s.start_time==='06:00').length,2);
 assert.equal(result.additions.filter(s=>s.day===week&&s.start_time==='14:00').length,2);
 assert.equal(result.additions.find(s=>s.day==='2027-01-08').end_time,'15:00');
});
test('manual shifts count toward minimum, unavailable and inactive staff do not',()=>{
 const shifts=[shift('a',week,'08:00','12:00')];
 const result=plan([day()],{shifts,members:[members[0],{...members[1],active:false},{...members[2],company_id:'two'},members[3]],rules:{availability:{d:[false,true,true,true,true,true,true]}}});
 assert.equal(result.additions.length,0);
 assert.equal(result.gaps.length,1);
 assert.equal(result.gaps[0].start_time,'12:00');
 assert.equal(result.gaps[0].missing,1);
 assert.equal(result.uncovered,240);
 assert.equal(shifts[0].end_time,'12:00');
});
test('approved leave and minimum rest both block overnight assignments',()=>{
 const result=plan([day('20:00','04:00')],{members:members.slice(0,2),leaves:[{company_id:'one',user_id:'a',starts_on:'2027-01-05',ends_on:'2027-01-05',status:'approved'}],shifts:[shift('b','2027-01-05','09:00','17:00')],rules:{rest:10}});
 assert.equal(result.additions.length,0);
 assert.equal(result.uncovered,480);
});
test('weekly hours and days cap include existing work, and staff are rotated',()=>{
 const result=plan([day(),day(),day(),day(),day()],{weeklyHours:8,shifts:[shift('a','2027-01-09','10:00','18:00')]});
 assert.equal(result.additions.length,3);
 assert.equal(new Set(result.additions.map(s=>s.user_id)).size,3);
 assert.equal(result.uncovered,960);
 assert.equal(plan([day(),day()],{members:[members[0]],rules:{maxDays:1}}).uncovered,480);
});
test('a full day uses three shifts and rerunning the planner adds nothing',()=>{
 const days=[day('00:00','00:00')];
 const result=plan(days);
 assert.equal(result.additions.length,3);
 assert.equal(result.uncovered,0);
 assert.equal(plan(days,{shifts:result.additions}).additions.length,0);
});
test('one person cannot fill two shifts on the same date',()=>{
 const r=plan([day('06:00','22:00')],{members:[members[0]],rules:{rest:0}});
 assert.equal(r.additions.length,1);
 assert.equal(r.gaps[0].start_time,'14:00');
 assert.equal(r.uncovered,480);
});

test('rebuild replaces only the selected company and editable days, retaining matching shifts',()=>{
 const shifts=[shift('a',week,'06:00','10:00'),shift('b','2027-01-05','11:00','12:00'),shift('c','2027-01-11','09:00','12:00'),{...shift('d','2027-01-05','10:00','11:00'),company_id:'two'}];
 const result=plan([day(),day()],{shifts,from:'2027-01-05',rebuild:true});
 assert.equal(result.removals.length,1);
 assert.equal(result.removals[0].user_id,'b');
 assert.equal(result.additions.length,1);
 assert.equal(result.additions[0].start_time,'08:00');
 assert.equal(result.additions[0].day,'2027-01-05');
 assert.equal(plan([day()],{shifts:[shift('a',week,'08:00','16:00')],rebuild:true}).removals.length,0);
});

const request={company_id:'one',user_id:'a',starts_on:week,ends_on:week,status:'pending'};
function coverage(extra={}){
 const rules={...defaultRules(),days:Array.from({length:7},()=>day('08:00','16:00',2))};
 return assessLeave({cid:'one',members,weeklyHours:48,rules,request,leaves:[],shifts:[shift('a',week,'08:00','16:00'),shift('b',week,'08:00','16:00')],...extra});
}
test('leave needs a real available replacement and never counts the applicant',()=>{
 const r=coverage({leaves:[{...request,user_id:'c',status:'approved'}]});
 assert.equal(r.lost.length,1);
 assert.equal(r.intervals[0].before,2);
 assert.equal(r.intervals[0].scheduled,1);
 assert.equal(r.intervals[0].suggested[0],'d');
 assert.equal(r.intervals[0].missing,0);
 assert.equal(r.uncovered,0);
 const short=coverage({members:members.slice(0,2)});
 assert.equal(short.uncovered,480);
 assert.equal(short.intervals[0].missing,1);
});
test('leave on a week boundary counts overnight absences and existing shortages separately',()=>{
 const rules={...defaultRules(),days:weekdaysForNight()};
 function weekdaysForNight(){return Array.from({length:7},(_,i)=>({...day('22:00','06:00',2),enabled:i===6}));}
 const r=coverage({rules,members:members.slice(0,2),shifts:[shift('a','2027-01-03','22:00','06:00')]});
 assert.equal(r.lost.length,1);
 assert.equal(r.intervals[0].before,1);
 assert.equal(r.intervals[0].scheduled,0);
 assert.equal(r.intervals[0].missing,1);
 assert.equal(r.uncovered,480);
});
