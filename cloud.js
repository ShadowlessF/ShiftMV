let client;
export async function connect(){
 const c=window.SHIFTMV_CONFIG||{};
 if(!c.supabaseUrl||!c.supabasePublishableKey)return null;
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(c.supabaseUrl))throw Error('Check the Supabase project URL in config.js.');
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
 const result={user};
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
