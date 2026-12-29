import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays,monday,daysBetween,shiftHours,shiftOverlapsLeave,escapeHtml,csvCell,availableDays,checkLeave,defaults,makeDemo} from '../core.js';
test('calendar arithmetic crosses years and leap days',()=>{
 assert.equal(addDays('2026-12-31',1),'2027-01-01');
 assert.equal(addDays('2028-02-28',1),'2028-02-29');
 assert.equal(monday('2027-01-03'),'2026-12-28');
 assert.equal(daysBetween('2028-02-28','2028-03-01'),3);
});
test('overnight shifts count time and overlap next-day leave',()=>{
 const s={day:'2027-01-01',start_time:'22:00',end_time:'06:00'};
 assert.equal(shiftHours(s),8);
 assert.equal(shiftOverlapsLeave(s,{starts_on:'2027-01-02',ends_on:'2027-01-02'}),true);
 assert.equal(shiftOverlapsLeave({...s,end_time:'00:00'},{starts_on:'2027-01-02',ends_on:'2027-01-02'}),false);
});
test('pending leave reserves allowance; rejected leave does not',()=>{
 const leaves=[{user_id:'a',kind:'annual',starts_on:'2027-01-05',ends_on:'2027-01-07',status:'pending'},{user_id:'a',kind:'annual',starts_on:'2027-02-01',ends_on:'2027-02-10',status:'rejected'}];
 assert.equal(availableDays(leaves,'a','annual','2027',defaults),27);
 assert.throws(()=>checkLeave(leaves,'a','sick','2027-01-06','2027-01-06',defaults,'2027-01-01'),/overlap/);
 assert.throws(()=>checkLeave(leaves,'a','annual','2027-03-01','2027-03-30',defaults,'2027-01-01'),/Not enough/);
});
test('date, year and company notice policy are enforced',()=>{
 assert.throws(()=>checkLeave([],'a','annual','2026-12-31','2027-01-03',defaults,'2026-12-30'),/calendar year/);
 assert.throws(()=>checkLeave([],'a','annual','2027-01-02','2027-01-03',{...defaults,noticeDays:7},'2027-01-01'),/notice/);
 assert.doesNotThrow(()=>checkLeave([],'a','sick','2027-01-02','2027-01-03',{...defaults,noticeDays:7},'2027-01-01'));
});
test('untrusted text is escaped and spreadsheet formula cells are neutralized',()=>{
 assert.equal(escapeHtml('<img src=x onerror="bad()">'),'&lt;img src=x onerror=&quot;bad()&quot;&gt;');
 assert.equal(csvCell(' =1+1'),'"\' =1+1"');
 assert.equal(csvCell('a"b'),'"a""b"');
});
test('demo companies have independent policy objects',()=>{
 const d=makeDemo();d.companies[0].settings.departments.push('Unique');
 assert.equal(d.companies[1].settings.departments.includes('Unique'),false);
 assert.equal(d.companies.length,3);
});
