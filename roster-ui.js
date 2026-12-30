import {escapeHtml as e,addDays} from './core.js';
import {weekdays,defaultRules,availabilityFor,validateRules} from './planner.js';

export function rosterRulesPanel(company,team){
 const r=company.settings.autoRoster||defaultRules();
 const row=(d,i)=>{
  const day=weekdays[i];
  return '<div class="opening" data-index="'+i+'">'+
   '<label><input class="open-day" type="checkbox" '+(d.enabled?'checked':'')+' aria-label="'+day+' open">'+day+'</label>'+
   '<label>Opens<input aria-label="'+day+' opening time" type="time" class="opens" required value="'+e(d.open)+'"></label>'+
   '<label>Closes<input aria-label="'+day+' closing time" type="time" class="closes" required value="'+e(d.close)+'"></label>'+
   '<label>Staff needed<input aria-label="'+day+' staff needed" type="number" min="1" max="100" required class="minimum" value="'+e(d.minimum)+'"></label></div>';
 };
 const days=team.map(m=>'<div class="availability" data-person="'+e(m.user_id)+'"><span>'+e(m.full_name)+' <small>'+e(m.role)+'</small></span>'+
  availabilityFor(m,r).map((available,i)=>'<label><input type="checkbox" aria-label="'+e(m.full_name)+' available '+weekdays[i]+'" '+(available?'checked':'')+'><span>'+weekdays[i].slice(0,2)+'</span></label>').join('')+'</div>').join('');
 return '<section class="panel" id="auto-rules"><div class="panel-head row between wrap"><div><h2>Auto-rostering</h2><p class="hint">Choose how many people should be working at the same time.</p></div><span class="tag">'+team.length+' active members</span></div>'+
 '<div class="panel-body form-stack"><div class="row between wrap"><h3>Opening hours</h3><button type="button" data-action="copy-monday">Copy Monday to all days</button></div>'+
 '<p class="hint">Untick a day to close. Earlier closing times run overnight. Equal times mean 24 hours. All times are local to the Maldives.</p>'+
 '<div class="openings">'+r.days.map(row).join('')+'</div>'+
 '<div class="limits"><label>Max hours per shift<input type="number" name="maxShift" value="'+e(r.maxShift)+'" required min="1" max="12"></label>'+
 '<label>Max days per week<input type="number" name="maxDays" value="'+e(r.maxDays)+'" required min="1" max="7"></label>'+
 '<label>Hours between shifts<input type="number" name="rest" value="'+e(r.rest)+'" required min="0" max="24"></label></div>'+
 '<p class="hint">The weekly hours target above caps new assignments. Shift lengths adjust to fit opening hours. Manual shift patterns are available separately.</p>'+
 '<h3>Who can work each day?</h3><p class="hint">Tick available days. Leave a row blank to exclude someone from new assignments. Overnight shifts require availability on both days. Only active staff are selected by default.</p>'+
 '<div class="available-days">'+days+'</div>'+
 '<div class="form-actions"><button class="primary" type="submit">Save roster settings</button></div></div></section>';
}
export function readRules(form,previous){
 const values=new FormData(form);
 const days=[...form.querySelectorAll('.opening')].map(row=>({
  enabled:row.querySelector('.open-day').checked,open:row.querySelector('.opens').value,
  close:row.querySelector('.closes').value,minimum:Number(row.querySelector('.minimum').value)
 }));
 const availability={...previous?.availability};
 for(const row of form.querySelectorAll('.availability')){
  availability[row.dataset.person]=[...row.querySelectorAll('input')].map(box=>box.checked);
 }
 return validateRules({days,availability,maxShift:Number(values.get('maxShift')),maxDays:Number(values.get('maxDays')),rest:Number(values.get('rest'))});
}
export function copyHours(){
 const [first,...others]=document.querySelectorAll('.opening');
 const controls=first.querySelectorAll('input');
 for(const row of others)row.querySelectorAll('input').forEach((input,i)=>{
  if(input.type==='checkbox')input.checked=controls[i].checked;
  else input.value=controls[i].value;
 });
}
const range=s=>s.start_time.slice(0,5)+'–'+s.end_time.slice(0,5)+(s.start_time.slice(0,5)>=s.end_time.slice(0,5)?' (+1 day)':'');
export function previewBody(draft,person,fmtDay){
 const {week,from,rules,rebuild,additions,removals,gaps,required,uncovered,name,weeklyHours,eligible}=draft;
 const mode=(value,title,desc)=>'<button type="button" class="plan-mode" aria-pressed="'+(rebuild===value)+'" data-plan-mode="'+(value?'rebuild':'fill')+'"><strong>'+title+'</strong><small>'+desc+'</small></button>';
 const showDates=d=>fmtDay(d,{weekday:'short',day:'numeric',month:'short'});
 const hours=m=>Number((m/60).toFixed(2));
 const list=(items,title,kind)=>items.length?'<section class="plan-list '+kind+'"><h3>'+title+' · '+items.length+'</h3>'+items.map(s=>
  '<div><b>'+showDates(s.day)+'</b><span>'+e(range(s))+'</span><span>'+(kind==='gaps'?s.missing+' more needed':e(person(s.user_id)))+'</span></div>').join('')+'</section>':'';
 const change=additions.length+removals.length;
 return '<div class="form-stack"><div><strong>'+e(name)+' · '+showDates(week)+' – '+showDates(addDays(week,6))+'</strong>'+
 '<p class="hint">'+eligible+' available team members · Up to '+rules.maxShift+'h per shift, '+weeklyHours+'h per week · '+rules.rest+'h rest</p></div>'+
 '<div class="plan-modes">'+mode(false,'Fill gaps','Keep existing assignments.')+mode(true,'Rebuild week','Replace shifts on editable days.')+'</div>'+
 '<div class="plan-counts"><div><strong>'+additions.length+'</strong>New shifts</div><div><strong>'+removals.length+'</strong>To remove</div><div><strong>'+hours(uncovered)+'h</strong>Unfilled staff hours</div></div>'+
 (from>week?'<div class="hint">Only opening days from '+showDates(from)+' onward are included. Past dates are unchanged.</div>':'')+
 (required?'<p>'+hours(required-uncovered)+' of '+hours(required)+' staff hours covered after applying. '+(gaps.length?'Review the gaps below before saving.':'All required times are covered.')+'</p>':'<div class="notice">No open days left this week. Check opening hours or choose a later week.</div>')+
 (rebuild&&removals.length?'<div class="notice">Rebuilding removes the listed shifts, including manual shifts on closed days or for people you excluded. Review each removal.</div>':'')+
 list(gaps,'Still needs cover','gaps')+list(removals,'Shifts to remove','removed')+list(additions,'Proposed shifts','added')+
 (!change&&required?'<p class="hint">'+(uncovered?'No more shifts fit the current availability and limits.':'No changes needed.')+'</p>':'')+
 '<p class="hint">One shift start per person each day. Weekly limits use the shift’s start date. Approved leave is blocked. Review pending leave, role coverage and breaks separately.</p>'+
 '<form id="apply-plan" class="form-stack">'+
 (removals.length?'<label class="confirm-plan"><input type="checkbox" required> I confirm the listed shift removals.</label>':'')+
 '<p role="alert" class="error-text"></p><div class="form-actions"><button type="button" data-action="roster-settings">Edit settings</button><button type="button" data-action="close">Cancel</button>'+
 (change&&required?'<button type="submit" class="primary">'+(gaps.length?'Apply partial roster':'Apply roster')+'</button>':'')+'</div></form></div>';
}

export function coveragePanel(result,person,fmtDay,configured){
 const {intervals,lost,suggestions,review,uncovered}=result;
 const title=uncovered?'Staffing shortage':review.length?'Manual review needed':!intervals.length?'No opening hours affected':suggestions.length?'Cover possible with changes':'Covered as scheduled';
 const describe=s=>fmtDay(s.day,{weekday:'short',day:'numeric',month:'short'})+' · '+e(range(s));
 const rows=intervals.map(r=>'<div class="cover-row"><div><strong>'+describe(r)+'</strong>'+
  '<p class="hint">'+r.minimum+' needed · '+r.before+' scheduled before · '+r.scheduled+' after leave</p>'+
  (r.suggested.length?'<p class="hint">Suggested · '+r.suggested.map(id=>e(person(id))).join(', ')+'</p>':'')+
  (r.before<r.minimum?'<small>Already short by '+(r.minimum-r.before)+' before this request</small>':'')+'</div>'+
  '<span class="tag '+(r.missing?'rejected':r.suggested.length?'pending':'approved')+'">'+
  (r.missing?r.missing+' short':r.suggested.length?'Needs cover':'Covered')+'</span></div>').join('');
 return '<section class="coverage"><h3>'+title+'</h3><p class="hint">'+lost.length+' shifts removed by approval · '+suggestions.length+' proposed cover shifts · '+Number((uncovered/60).toFixed(2))+' staff hours still short</p>'+
 (!configured?'<p class="notice info">Using the default of 1 person from 06:00 to 22:00 daily. Set your actual requirements in Settings.</p>':'')+
 (review.length?'<div class="notice">Check duties outside opening hours separately. '+review.map(describe).join(', ')+'</div>':'')+
 (rows?'<div class="cover-list" tabindex="0" aria-label="Staffing by time">'+rows+'</div>':'')+
 '<p class="hint">Checks opening periods against minimum headcount, approved leave and roster limits. Check job skills, breaks and other pending requests separately. Approval removes conflicting shifts. To assign cover, use Fill gaps in the roster after approval.</p></section>';
}
