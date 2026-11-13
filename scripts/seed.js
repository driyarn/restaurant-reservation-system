import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../src/config.js';
const c=loadConfig();
if(!c.supabaseUrl||!c.supabaseSecretKey)throw new Error('Development seed requires SUPABASE_URL and server-only SUPABASE_SECRET_KEY. Alternatively run supabase/seed.sql in your project SQL editor.');
const db=createClient(c.supabaseUrl,c.supabaseSecretKey,{auth:{persistSession:false,autoRefreshToken:false}});
const id=(prefix,n)=>`${prefix}000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const packages=[
  {id:id('70',1),title:"Chef's Table",description:'Development offering: a hosted dining experience for your group.',inclusions:['Hosted dining experience','Reserved seating','Event coordination'],image_url:'/assets/cd6c7.png',pricing_model:'flat',full_price_centavos:2000000,included_guests:12,unit_price_centavos:150000,min_guests:2,max_guests:12,duration_minutes:120,published:true},
  {id:id('70',2),title:'Season Tasting',description:'Development offering: a guided seasonal celebration.',inclusions:['Seasonal experience','Reserved seating','Host service'],image_url:'/assets/67e6e.png',pricing_model:'flat',full_price_centavos:1000000,included_guests:30,unit_price_centavos:200000,min_guests:1,max_guests:30,duration_minutes:120,published:true},
  {id:id('70',3),title:'Private Celebration',description:'Development offering: an exclusive gathering for a special occasion.',inclusions:['Exclusive space reservation','Event coordination','Celebration setup'],image_url:'/assets/28b34.png',pricing_model:'flat',full_price_centavos:3000000,included_guests:40,unit_price_centavos:250000,min_guests:4,max_guests:40,duration_minutes:180,published:true},
];
const resources=[{id:id('71',1),label:'Table 01',kind:'table',location:'Main dining room',capacity:4},{id:id('71',2),label:'Table 02',kind:'table',location:'Main dining room',capacity:6},{id:id('71',3),label:'Celebration Room',kind:'private_room',location:'Private dining',capacity:40}];
const events=[14,21].map((days,i)=>{const start=new Date(Date.now()+days*86400000);start.setUTCHours(10,0,0,0);return {id:id('72',i+1),package_id:packages[i===0?1:0].id,title:`${i===0?'Season Tasting':"Chef's Table"}`,venue:'Krusty Krab Dining Hall',starts_at:start.toISOString(),ends_at:new Date(start.getTime()+7200000).toISOString(),capacity:i===0?30:12,admission_price_centavos:i===0?200000:150000,published:true};});
for(const [table,rows] of [['packages',packages],['resources',resources],['events',events]]){
  const {error}=await db.from(table).upsert(rows,{onConflict:'id',ignoreDuplicates:true});
  if(error)throw new Error(`Development seed failed for ${table}. Check database setup and server credentials.`);
}
console.log('Development catalog seeded. Existing records were preserved; no users or financial transactions were created.');
