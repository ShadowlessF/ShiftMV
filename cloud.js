let client;
export async function connect(){
 const c=window.SHIFTMV_CONFIG||{};
 if(!c.supabaseUrl||!c.supabasePublishableKey)return null;
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(c.supabaseUrl))throw Error('Check the Supabase project URL in config.js.');
 // The anonymous readiness check returns a boolean only, never company data.
 const status=await fetch(new URL('/rest/v1/rpc/shiftmv_ready',c.supabaseUrl),{
  headers:{apikey:c.supabasePublishableKey},cache:'no-store',signal:AbortSignal.timeout(10000)
 });
 if(status.status===404 || (status.ok && await status.json()!==true)){
  throw Object.assign(Error('Cloud setup is in progress. Sign-in and registration will open when the company database is ready. You can try the demo below.'),{code:'SETUP_PENDING'});
 }
 if(!status.ok)throw Error('Cloud connection unavailable.');
 const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.1');
 client=createClient(c.supabaseUrl,c.supabasePublishableKey);
 return client;
}
export async function call(name,args={}){
 const {data,error}=await client.rpc(name,args);
 if(error)throw Error(error.message);
 return data;
}
export async function loadWorkspace(){
 const {data:{user},error}=await client.auth.getUser();
 if(error)throw error;
 if(!user)throw Error('Please sign in again.');
 const queries=[['companies',client.from('companies').select('*').order('id')],['members',client.from('members').select('*').order('company_id').order('user_id')],['shifts',client.from('shifts').select('*').order('day').order('id').gte('day',new Date(new Date().getFullYear()-1,0,1).toISOString().slice(0,10))],['leaves',client.from('leave_requests').select('*').order('created_at',{ascending:false}).order('id')],['invitations',client.from('invitations').select('*').order('id')],['activity',client.from('activity').select('*').order('created_at',{ascending:false}).limit(50)]];
 const result={user,subscriptionAccess:'unavailable'};
 // Older installations remain usable before the reporting migration is applied.
 try{
  const permission=await client.rpc('can_view_subscriptions');
  if(permission.error?.code==='PGRST202')result.subscriptionAccess='missing';
  else if(!permission.error)result.subscriptionAccess=permission.data===true?'allowed':'denied';
 }catch{ /* Reporting is optional. Fail closed. */ }
 result.logAccess='unavailable';
 try{
  const access=await client.rpc('shiftmv_activity_access');
  if(access.error?.code==='PGRST202')result.logAccess='missing';
  else if(!access.error&&typeof access.data==='boolean')result.logAccess=access.data?'allowed':'company';
 }catch{ /* Optional reporting must not prevent sign-in. */ }
 result.tools='unavailable';
 try{
  const {data,error}=await client.rpc('shiftmv_inbox');
  if(error?.code==='PGRST202')result.tools='missing';
  else if(!error&&Array.isArray(data?.alerts)&&Array.isArray(data?.swaps)&&Array.isArray(data?.peers)){
   Object.assign(result,{tools:'ready',alerts:data.alerts,swaps:data.swaps,peers:data.peers});
  }
 }catch{ /* Older workspaces keep access to existing functions. */ }
 // Paginate business data; Supabase's default 1000-row limit must not silently truncate a roster.
 for(const [name,query] of queries){
  let rows=[],from=0;
  while(true){
   const {data,error}=await query.range(from,from+499);
   if(error)throw error;
   rows.push(...data);
   if(data.length<500||name==='activity')break;
   from+=500;
  }
  result[name]=rows;
 }
 return result;
}
