import test from 'node:test';
import assert from 'node:assert/strict';
import {currentShift,demoPunch,shiftState,timeCard} from '../attendance.js';
import {defaultRules,planWeek} from '../planner.js';
const night={id:'night',user_id:'a',company_id:'c',day:'2027-01-03',start_time:'22:00:00',end_time:'06:00:00',label:'Night',version:1};
const at=t=>Date.parse(t+'+05:00');
test('overnight check-in opens exactly at start and ends at the scheduled end',()=>{
 assert.equal(shiftState(night,at('2027-01-03T21:59:59')),'Upcoming');
 assert.equal(shiftState(night,at('2027-01-03T22:00:00')),'Awaiting check-in');
 assert.equal(shiftState(night,at('2027-01-04T05:59:59')),'Awaiting check-in');
 assert.equal(shiftState(night,at('2027-01-04T06:00:00')),'No check-in');
});
test('a late check-out takes priority over the next shift and cannot be repeated',()=>{
 const first={...night},second={...night,id:'next',day:'2027-01-04',start_time:'10:00',end_time:'18:00'};
 const rows=[second,first],start=at('2027-01-03T23:53'),late=at('2027-01-04T10:45');
 assert.throws(()=>demoPunch(rows,'b',first,'in',start));
 demoPunch(rows,'a',first,'in',start);
 assert.equal(currentShift(rows,'a',late),first);
 assert.throws(()=>demoPunch(rows,'a',second,'in',late));
 demoPunch(rows,'a',first,'out',late);
 assert.throws(()=>demoPunch(rows,'a',first,'out',late));
 assert.equal(currentShift(rows,'a',late),second);
});
test('unmigrated workspaces do not offer a local punch',()=>{
 const html=timeCard([night],'a',false,false,at('2027-01-03T22:00'));
 assert.match(html,/setup pending/);
 assert.doesNotMatch(html,/data-punch/);
});
test('rebuilding the week preserves attended shifts',()=>{
 const shift={...night,checked_in_at:'2027-01-03T17:00:00Z'};
 const result=planWeek({cid:'c',week:'2026-12-28',members:[{company_id:'c',user_id:'a',active:true,role:'staff'}],shifts:[shift],leaves:[],weeklyHours:48,rules:defaultRules(),rebuild:true});
 assert.deepEqual(result.removals,[]);
 assert.ok(!result.additions.some(s=>s.day===shift.day));
});