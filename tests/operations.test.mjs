import test from 'node:test';
import assert from 'node:assert/strict';
import {audit,monthly,verifyPosition,defaults} from '../operations.js';
import {demoSwap} from '../exchange.js';
import {workbook} from '../workbook.js';
const night={company_id:'c',user_id:'1',id:'a',day:'2027-01-31',label:'Night',start_time:'22:00',end_time:'06:00'};
const now=Date.parse('2027-02-01T06:15:00+05:00');
test('overnight time flags respect grace and the full missed check-out delay',()=>{
 const shift={...night,checked_in_at:'2027-01-31T22:06:00+05:00'};
 assert.equal(audit(shift,defaults,now-1).missed,false);
 assert.equal(audit(shift,defaults,now).missed,true);
 assert.equal(audit(shift,defaults,now).late,6);
 assert.equal(audit({...shift,attendance_grace:6},defaults,now).late,0);
 assert.equal(audit(night,defaults,now).absent,true);
 assert.equal(audit(night,defaults,now-3600000).due,true);
 const a=audit({...shift,checked_out_at:'2027-02-01T05:45:00+05:00'},defaults,now);
 assert.equal(a.early,15);assert.equal(a.minutes,459);assert.equal(a.missed,false);
});
test('GPS checks reject missing, inaccurate and out-of-radius fixes',()=>{
 const site={geo:true,lat:4.17,lon:73.5,radius:150};
 assert.throws(()=>verifyPosition(site,{}));
 assert.throws(()=>verifyPosition(site,{latitude:4.17,longitude:73.5,accuracy:151}));
 assert.throws(()=>verifyPosition(site,{latitude:4.18,longitude:73.5,accuracy:20}));
 verifyPosition(site,{latitude:4.1701,longitude:73.5,accuracy:15});
});
test('reports count approved dates, honor overnight start month, exclude open time and export numbers',async()=>{
 const ctx={staff:[{user_id:'1',full_name:'=example',active:true}],shifts:[{...night,checked_in_at:'2027-01-31T22:00:00+05:00',checked_out_at:'2027-02-01T05:30:00+05:00'},{...night,day:'2027-01-02',checked_in_at:'2027-01-02T22:00:00+05:00'}],leaves:[{status:'approved',user_id:'1',starts_on:'2027-01-30',ends_on:'2027-01-31'}],rules:defaults};
 const {summary,detail}=monthly(ctx,'2027-01');
 assert.deepEqual(summary[1].slice(0,7),['=example',2,16,7.5,0,1,0]);assert.equal(summary[1][8],2);
 assert.equal(monthly(ctx,'2027-02').detail.length,1);
 const x=workbook({Summary:summary,Shifts:detail});
 const xml=await x.text();
 assert.ok(xml.includes('=example</t>'));assert.ok(!xml.includes('<f>'));assert.ok(xml.includes('<v>7.5</v>'));
});
test('swap approval preserves both original shifts on an overnight conflict',()=>{
 const a={...night,day:'2099-01-31'},b={...night,day:'2099-02-02',id:'b',user_id:'2'};
 const db={shifts:[a,b,{...night,id:'conflict',day:'2099-02-01',user_id:'2',start_time:'05:00',end_time:'13:00'}]};
 const r={id:'s',requester:'1',peer:'2',offered:'a',returned:'b',status:'pending'};
 const ctx={uid:'3',cid:'c',manager:true,peers:[{user_id:'1'},{user_id:'2'}],swaps:[r],leaves:[],shifts:db.shifts};
 assert.throws(()=>demoSwap(db,ctx,{swap_id:'s',step:'approve'}),/conflicting/);
 assert.equal(r.status,'pending');assert.equal(db.shifts.length,3);
});