import test from 'node:test';
import assert from 'node:assert/strict';
import {userRoutes} from '../src/features/users/routes.js';
import {errorHandler} from '../src/lib/errors.js';

const actorId='11111111-1111-4111-8111-111111111111';
const targetId='22222222-2222-4222-8222-222222222222';
function fixture({role='super_admin',wrong=false,mismatch=false,session=true,verifyThrow=false,denied,deleteError,deleteThrow=false,claimRole='staff'}={}) {
 const calls=[];
 const clients={forPasswordVerification:()=>({auth:{
  async signInWithPassword(){calls.push('verify');if(verifyThrow)throw new Error('private provider error');return {data:{user:{id:mismatch?targetId:actorId},session:session?{access_token:'temporary'}:null},error:wrong?{message:'secret'}:null};},
  async signOut(options){calls.push(['cleanup',options]);}
 }}),admin:{
  async rpc(name,args){calls.push([name,args]);return name==='request_operations_deletion'?{data:{id:targetId,role:claimRole,claim_id:'claim'},error:denied?{message:denied}:null}:{data:true};},
  auth:{admin:{async deleteUser(...args){calls.push(['delete',...args]);if(deleteThrow)throw new Error('private provider error');return {error:deleteError?{message:'private provider error'}:null};}}}
 }};
 const router=userRoutes({clients,config:{}});
 return {calls,async remove(body={password:'current',reason:'Staff departure'},target=targetId,requestActorId=actorId){
 const route=router.stack.find(layer=>layer.route?.path==='/users/:id'&&layer.route.methods.delete)?.route;
 if(!route)return {status:404};
 const req={body,params:{id:target},actor:{id:requestActorId,email:'actor@example.test',role}};
 let complete;
 const res={statusCode:200,headers:{},setHeader(key,value){this.headers[key]=value;},append(key,value){this.headers[key]=value;},status(value){this.statusCode=value;return this;},json(body){this.body=body;complete?.();return this;},send(body){return this.json(body);}};
 try{for(const layer of route.stack){if(res.body)break;await new Promise((resolve,reject)=>{complete=resolve;try{Promise.resolve(layer.handle(req,res,error=>error?reject(error):resolve())).catch(reject);}catch(error){reject(error);}});}}catch(error){errorHandler(error,req,res,()=>{});}
 return {status:res.statusCode,body:res.body};
 }};
}
for(const role of ['customer','staff','admin'])test(`${role} cannot permanently anonymize operations accounts`,async()=>{const h=fixture({role});assert.equal((await h.remove()).status,403);assert.deepEqual(h.calls,[]);});
for(const body of [{password:'current'},{password:'',reason:'valid'},{password:'current',reason:'x'},{password:'current',reason:'valid',role:'staff'}])test('deletion requires strict password and audit reason',async()=>{const h=fixture();assert.equal((await h.remove(body)).status,400);assert.deepEqual(h.calls,[]);});
test('Super Admin cannot target themselves',async()=>{const h=fixture();assert.equal((await h.remove(undefined,actorId)).status,403);assert.deepEqual(h.calls,[]);});
for(const options of [{wrong:true},{mismatch:true},{session:false},{verifyThrow:true}])test('password verification must prove same actor with session without leaking details',async()=>{const h=fixture(options);const r=await h.remove();assert.equal(r.status,400);assert.doesNotMatch(JSON.stringify(r.body),/private|secret/);assert.equal(h.calls.some(c=>Array.isArray(c)&&c[0]==='request_operations_deletion'),false);if(options.session!==false&&options.verifyThrow!==true)assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);});
for(const denied of ['FORBIDDEN: Customer and Super Admin targets are excluded.','CONFLICT: Account must be inactive for seven complete days.','CONFLICT: Account was reactivated.'])test('database eligibility rejection prevents Auth deletion',async()=>{const h=fixture({denied});const r=await h.remove();assert.ok([403,409].includes(r.status));assert.equal(h.calls.some(c=>c[0]==='delete'),false);assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);});
for(const options of [{deleteError:true},{deleteThrow:true}])test('failed Auth deletion releases claim for safe retry and hides provider details',async()=>{const h=fixture(options);const r=await h.remove();assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(r.body),/private provider/);assert.ok(h.calls.some(c=>c[0]==='finish_account_deletion'&&c[1].p_success===false));assert.deepEqual(h.calls.at(-1),['cleanup',{scope:'local'}]);});
test('eligible deletion uses guarded hard delete then records claim success',async()=>{const h=fixture();const r=await h.remove();assert.equal(r.status,200);assert.deepEqual(r.body,{data:{anonymized:true}});assert.deepEqual(h.calls,['verify',['request_operations_deletion',{p_actor_id:actorId,p_user_id:targetId,p_reason:'Staff departure'}],['delete',targetId,false],['finish_account_deletion',{p_user_id:targetId,p_claim_id:'claim',p_success:true}],['cleanup',{scope:'local'}]]);});
test('unexpected claim role fails closed before Auth deletion',async()=>{const h=fixture({claimRole:'super_admin'});assert.equal((await h.remove()).status,503);assert.equal(h.calls.some(c=>c[0]==='delete'),false);});

test('password deletion attempts are limited per acting Super Admin across target accounts',async()=>{
 const h=fixture({wrong:true});
 for(let attempt=0;attempt<5;attempt++)assert.equal((await h.remove()).status,400);
 const limited=await h.remove(undefined,'33333333-3333-4333-8333-333333333333');
 assert.equal(limited.status,429);
 assert.deepEqual(limited.body,{error:{code:'RATE_LIMIT',message:'Too many anonymization attempts. Please wait 15 minutes before trying again.'}});
 assert.equal(h.calls.filter(call=>call==='verify').length,5);
 assert.equal((await h.remove(undefined,targetId,'44444444-4444-4444-8444-444444444444')).status,400);
 assert.equal(h.calls.filter(call=>call==='verify').length,6);
});
