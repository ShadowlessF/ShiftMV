export const defaults = {weeklyHours:48,annualDays:30,sickDays:30,noticeDays:0,departments:['Operations','Front of house','Kitchen'],shiftPatterns:[{name:'Morning',start:'06:00',end:'14:00'},{name:'Evening',start:'14:00',end:'22:00'}],requirements:''};
export function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Indian/Maldives',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function addDays(day,n){const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function monday(day=today()){const d=new Date(day+'T12:00:00Z');return addDays(day,-((d.getUTCDay()+6)%7));}
export function daysBetween(a,b){return Math.round((new Date(b+'T12:00:00Z')-new Date(a+'T12:00:00Z'))/86400000)+1;}
export function shiftHours(s){const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));return ((min(s.end_time)-min(s.start_time)+1440)%1440)/60;}
export function shiftOverlapsLeave(s,l){const start=new Date(s.day+'T'+s.start_time.slice(0,5)+':00Z').getTime();return start<new Date(addDays(l.ends_on,1)+'T00:00:00Z').getTime()&&start+shiftHours(s)*3600000>new Date(l.starts_on+'T00:00:00Z').getTime();}
export function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function csvCell(value){const s=String(value??'');return '"'+(/^[\s]*[=+\-@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';}
export function availableDays(leaves,uid,kind,year,settings){const used=leaves.filter(l=>l.user_id===uid&&l.kind===kind&&l.starts_on.startsWith(String(year))&&['pending','approved'].includes(l.status)).reduce((n,l)=>n+daysBetween(l.starts_on,l.ends_on),0);return Math.max(0,settings[kind==='annual'?'annualDays':'sickDays']-used);}
export function checkLeave(leaves,uid,kind,first,last,settings,now=today()){if(!first||!last||first<now||last<first||first.slice(0,4)!==last.slice(0,4))throw Error('Choose dates in one calendar year, starting today or later.');if(kind==='annual'&&first<addDays(now,settings.noticeDays))throw Error('This request does not meet the company notice period.');if(leaves.some(l=>l.user_id===uid&&['pending','approved'].includes(l.status)&&l.starts_on<=last&&l.ends_on>=first))throw Error('These dates overlap an existing request.');if(['annual','sick'].includes(kind)&&daysBetween(first,last)>availableDays(leaves,uid,kind,first.slice(0,4),settings))throw Error('Not enough available leave days. Pending requests reserve days.');}
export function makeDemo(){
 const week=monday(), names=['Lagoon Café','Coral Market','Palm Guesthouse'];
 const companies=names.map((name,i)=>({id:'demo-'+i,name,industry:['Café & restaurant','Retail','Hospitality'][i],settings:structuredClone(defaults),version:1}));
 const people=[['Fizan Ahmed','owner','Operations'],['Aisha Ali','staff','Front of house'],['Ibrahim Zain','staff','Kitchen'],['Fathimath Noor','staff','Front of house'],['Hassan Rilwan','admin','Operations'],['Mariyam Sana','staff','Kitchen']];
 const members=companies.flatMap(c=>people.map((p,i)=>({company_id:c.id,user_id:'person-'+i,full_name:p[0],role:p[1],department:p[2],active:true})));
 const shifts=members.filter(m=>m.role!=='owner').flatMap((m,i)=>Array.from({length:5},(_,j)=>({id:m.company_id+'-'+m.user_id+'-'+j,company_id:m.company_id,user_id:m.user_id,day:addDays(week,(j+i)%7),start_time:i%2?'14:00':'06:00',end_time:i%2?'22:00':'14:00',label:i%2?'Evening':'Morning',version:1})));
 const start=addDays(today(),3),end=addDays(start,1);
 const leaves=companies.map(c=>({id:'request-'+c.id,company_id:c.id,user_id:'person-1',kind:'annual',starts_on:start,ends_on:end.slice(0,4)===start.slice(0,4)?end:start,reason:'Family time',status:'pending',decision_note:'',created_at:new Date().toISOString()}));
 return {companies,members,shifts,leaves,invitations:[],activity:companies.map(c=>({id:'activity-'+c.id,company_id:c.id,description:'Your demo workspace is ready',created_at:new Date().toISOString()}))};
}
