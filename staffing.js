// A staffing target is a planning number. Only actual members can cover shifts.
function targetFor(settings){
 const n=settings.staffCount;
 return Number.isSafeInteger(n)&&n>=0?n:null;
}
function activeStaff(team){
 return team.filter(m=>m.active&&m.role==='staff').length;
}
export function teamSummary(settings,team){
 const n=targetFor(settings);
 if(n===null)return '';
 const count=activeStaff(team);
 return '<div class="panel-body staffing-summary"><strong>'+count+' active staff · '+n+' planned</strong><p class="hint">'+difference(n,count)+'</p></div>';
}
function difference(target,count){
 if(target===null)return 'Using the active staff count.';
 if(target===count)return 'Staffing target met.';
 if(target<count)return (count-target)+' above the planned total.';
 return (target-count)+' more needed to reach your target.';
}
export function staffingPanel(settings,team){
 const n=targetFor(settings),count=activeStaff(team);
 return `<section class="panel staffing">
  <div class="panel-head row between wrap"><h2>Staffing</h2><span class="tag">${count} active staff</span></div>
  <div class="panel-body">
   <div class="staffing-fields">
    <div>
     <label>Number of staff<input name="staffCount" type="number" min="0" step="1" inputmode="numeric" value="${n??''}" placeholder="Auto (${count})" aria-describedby="staff-help"></label>
     <p id="staff-help" class="hint">Planned total, excluding owners and admins. Leave blank to follow active staff. Manage accounts in Team members.</p>
    </div>
    <div>
     <label>Staff needed at once<input name="staffMinimum" type="number" min="1" max="100" step="1" inputmode="numeric" aria-describedby="minimum-help"></label>
     <p id="minimum-help" class="hint">Sets the minimum for every open day. Adjust individual days under Opening hours. Auto-rostering and leave checks use these minimums.</p>
    </div>
   </div>
   <div class="row between wrap staffing-footer">
    <p role="status" id="staff-progress"></p>
    <button type="submit" class="primary">Save staffing</button>
   </div>
  </div>
 </section>`;
}
export function readStaffCount(form){
 const field=form.elements.staffCount;
 if(field.value==='')return null;
 const n=field.valueAsNumber;
 if(!Number.isSafeInteger(n)||n<0)throw Error('Enter a whole number of staff, starting at zero.');
 return n;
}
function openMinimums(form){
 return [...form.querySelectorAll('.open-day:checked')].map(day=>day.closest('.opening').querySelector('.minimum'));
}
export function syncMinimum(form){
 const input=form.elements.staffMinimum,minimums=openMinimums(form);
 const values=new Set(minimums.map(field=>field.value));
 input.disabled=minimums.length===0;
 input.placeholder=input.disabled?'All days closed':'Varies by day';
 input.value=values.size===1?minimums[0].value:'';
}
export function bindStaffing(form,team){
 const {staffCount,staffMinimum}=form.elements;
 const progress=form.querySelector('#staff-progress'),count=activeStaff(team);
 function showCount(){
  progress.textContent=staffCount.validity.valid&&(!staffCount.value||Number.isSafeInteger(staffCount.valueAsNumber))
   ?difference(readStaffCount(form),count):'Enter a whole number of staff, starting at zero.';
 }
 showCount();
 syncMinimum(form);
 staffCount.addEventListener('input',showCount);
 // Apply only a committed edit. A mixed week stays intact until explicitly changed.
 staffMinimum.addEventListener('change',()=>{
  if(!staffMinimum.value){syncMinimum(form);return;}
  if(staffMinimum.validity.valid)for(const minimum of openMinimums(form))minimum.value=staffMinimum.value;
 });
 form.addEventListener('input',event=>{
  if(event.target.matches('.minimum,.open-day'))syncMinimum(form);
 });
}
