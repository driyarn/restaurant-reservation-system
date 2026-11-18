import test from 'node:test';
import assert from 'node:assert/strict';
import {checkXenditRefund} from '../src/features/payments/process-refund.js';
import {AppError} from '../src/lib/errors.js';
const op={id:'operation',reference_id:'operation',payment_id:'payment',amount_centavos:25000,status:'review',creation_claimed_at:'2026-11-18'};
const payment={id:'payment',status:'paid',method:'xendit',provider_payment_id:'py-original'};
function fixture(provider){let posts=0;const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:payment})};return {clients:{admin:{rpc:async()=>({data:op})}},db:{from:()=>q},operation:op,provider:{...provider,createRefund:()=>{posts++;assert.fail('must not create');}},get posts(){return posts;}};}
test('authorization diagnostic is actionable without exposing provider body',async()=>{const f=fixture({listRefunds:async()=>{throw new AppError(503,'REFUND_CONFIGURATION','private key details');}});const r=await checkXenditRefund(f);assert.equal(r.diagnostic.code,'REFUND_CONFIGURATION');assert.match(r.diagnostic.message,/permissions/i);assert.doesNotMatch(JSON.stringify(r),/private key details/);assert.equal(f.posts,0);});
test('missing existing refund tells admin to reconcile rather than retry',async()=>{const f=fixture({listRefunds:async()=>[]});const r=await checkXenditRefund(f);assert.equal(r.diagnostic.code,'REFUND_UNRESOLVED');assert.match(r.diagnostic.message,/do not/i);assert.equal(f.posts,0);});
test('unknown transport errors are sanitized',async()=>{const f=fixture({listRefunds:async()=>{throw Error('secret credentials');}});const r=await checkXenditRefund(f);assert.equal(r.diagnostic.code,'REFUND_VERIFICATION_UNAVAILABLE');assert.doesNotMatch(JSON.stringify(r),/secret credentials/);});
