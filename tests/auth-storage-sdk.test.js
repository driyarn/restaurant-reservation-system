import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {createAuthStorage} from '../public/js/auth-storage.js';
const store=()=>{const data=new Map();return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
for(const remembered of [false,true])test(`Supabase SDK stores and clears the actual session using Remember me (${remembered})`,async()=>{
 const local=store(),session=store(),storage=createAuthStorage({local,session}),key='fixture-auth';storage.setRememberMe(remembered);
 const now=Math.floor(Date.now()/1000),id='11111111-1111-4111-8111-111111111111';
 const access_token=[{alg:'HS256',typ:'JWT'},{sub:id,role:'authenticated',aud:'authenticated',iat:now,exp:now+3600}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.fixture';
 const client=createClient('https://fixture.supabase.co','fixture-publishable',{auth:{storage,storageKey:key,persistSession:true,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async url=>{
  if(new URL(url).pathname.endsWith('/logout'))return new Response(null,{status:204});
  assert.ok(new URL(url).pathname.endsWith('/token'));
  return Response.json({access_token,refresh_token:'fixture-refresh',expires_in:3600,expires_at:now+3600,token_type:'bearer',user:{id,email:'fixture@example.test'}});
 }}});
 const signedIn=await client.auth.signInWithPassword({email:'fixture@example.test',password:'never-store-this-password'});assert.equal(signedIn.error,null);
 const destination=remembered?local:session,other=remembered?session:local;
 assert.equal(JSON.parse(destination.getItem(key)).access_token,access_token);assert.equal(other.getItem(key),null);assert.doesNotMatch(destination.getItem(key),/never-store-this-password/);
 assert.equal((await client.auth.getSession()).data.session.access_token,access_token);
 assert.equal((await client.auth.signOut({scope:'local'})).error,null);assert.equal(local.getItem(key),null);assert.equal(session.getItem(key),null);
});
