import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../src/config.js';
const email=process.argv[2];
if(!email||email==='--help'){
  console.log('Usage: npm run bootstrap-admin -- your-confirmed-email@example.com');
  console.log('Requires SUPABASE_URL and server-only SUPABASE_SECRET_KEY in .env. Sign up and verify the account first.');
  process.exit(email==='--help'?0:1);
}
const config=loadConfig();
if(!config.supabaseUrl||!config.supabaseSecretKey)throw new Error('Set SUPABASE_URL and server-only SUPABASE_SECRET_KEY in .env first.');
const db=createClient(config.supabaseUrl,config.supabaseSecretKey,{auth:{persistSession:false,autoRefreshToken:false}});
const {data:existing,error:readError}=await db.from('profiles').select('id').eq('role','admin').eq('active',true).limit(1);
if(readError)throw new Error('Unable to check administrator setup. Verify server credentials.');
if(existing.length)throw new Error('An active administrator already exists. Use User Management to assign additional roles.');
let target;
for(let page=1;page<=1000&&!target;page++){
  const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
  if(error)throw new Error('Unable to find registered account. Verify server credentials.');
  target=data.users.find(u=>u.email?.toLowerCase()===email.toLowerCase());
  if(data.users.length<100)break;
}
if(!target?.email_confirmed_at)throw new Error('A registered, email-confirmed account is required.');
const {error}=await db.from('profiles').update({role:'admin',active:true}).eq('id',target.id);
if(error)throw new Error('Administrator setup failed.');
console.log('First administrator configured. Sign out and sign in again to refresh the interface.');
