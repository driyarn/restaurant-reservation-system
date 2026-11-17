import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';

const email = 'new@example.test';
const invitationId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const ok = data => ({data, error: null});

function harness({actorRole = 'super_admin', existing = false, failFinalize = false, loseAuthResponse = false, failEmail = false, emailErrorCode='over_email_send_rate_limit', throwEmail=false, sendGate} = {}) {
  let identity = existing ? {id:userId, email} : null;
  let profile;
  let setupSent = false;
  let claimed = false;
  const claimId = '44444444-4444-4444-8444-444444444444';
  const sending = Promise.withResolvers();
  const created = [];
  const sent = [];
  const admin = {
    auth: {
      admin: {
        async createUser(attributes) {
          created.push(attributes);
          identity = {id:userId, email:attributes.email, app_metadata:attributes.app_metadata};
          return loseAuthResponse ? {error:{code:'unexpected_failure'}} : ok({user:identity});
        }
      }
    },
    async rpc(name, args) {
      assert.equal(args.p_email, email);
      assert.equal(args.p_actor_id, actorId);
      if (name === 'reserve_user_provisioning') {
        if (identity && identity.app_metadata?.operations_invitation_id !== invitationId) {
          return {error:{message:'CONFLICT: An account already uses this email.'}};
        }
        return ok({invitation_id:invitationId, user_id:identity?.id, completed:profile});
      }
      assert.equal(args.p_invitation_id, invitationId);
      if (name === 'claim_user_provisioning_setup') {
        assert.equal(args.p_user_id, userId);
        if (setupSent) return ok({sent:true});
        if (claimed) return {error:{message:'CONFLICT: A setup email is already being sent.'}};
        claimed = true;
        return ok({sent:false, claim_id:claimId});
      }
      if (name === 'record_user_provisioning_setup') {
        assert.equal(args.p_claim_id, claimId);
        assert.equal(args.p_user_id, userId);
        assert.equal(claimed, true);
        claimed = false;
        setupSent = args.p_sent;
        return ok(null);
      }
      assert.equal(name, 'complete_user_provisioning');
      if (failFinalize) {
        failFinalize = false;
        return {error:{message:'Database unavailable'}};
      }
      assert.equal(setupSent, true);
      profile = {id:identity.id, role:args.p_role, display_name:'New User', active:true};
      return ok(profile);
    }
  };
  const clients = {
    admin,
    anonymous: {
      auth: {
        async resetPasswordForEmail(recipient, options) {
          sent.push({recipient,...options});
          sending.resolve();
          await sendGate;
          if(throwEmail){throwEmail=false;throw new Error('Fixture network failure');}
          if (failEmail) {
            failEmail = false;
            return {error:{code:emailErrorCode}};
          }
          return ok({});
        }
      }
    },
    forToken: () => ({
      auth: {getUser: async () => ok({user:{id:actorId}})},
      from: () => ({
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return ok({id:actorId, role:actorRole, active:true}); }
      })
    })
  };
  const app = createApp({config:{appUrl:'http://localhost:3000'}, clients});
  const invite = (role = 'staff') => request(app).post('/api/users')
    .set('Authorization', 'Bearer test')
    .send({email:'  NEW@example.test  ', display_name:' New User ', role});
  return {invite, created, sent, sending:sending.promise, profile:() => profile};
}

for (const role of ['staff','admin']) {
  test(`Super Admin provisions a ${role} account and sends password setup`, async () => {
    const h = harness();
    const response = await h.invite(role);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.data.role, role);
    assert.equal(h.created[0].email, email);
    assert.equal(h.created[0].user_metadata.display_name, 'New User');
    assert.equal(h.created[0].app_metadata.operations_invitation_id, invitationId);
    assert.equal(h.created[0].email_confirm, true);
    assert.ok(h.created[0].password.length >= 32);
    assert.deepEqual(h.sent, [{recipient:email, redirectTo:'http://localhost:3000/?flow=recovery'}]);
  });
}

test('Admin cannot provision an account', async () => {
  const h = harness({actorRole:'admin'});
  assert.equal((await h.invite()).status, 403);
  assert.equal(h.created.length, 0);
});

test('provisioning rejects Super Admin as a target role', async () => {
  const h = harness();
  assert.equal((await h.invite('super_admin')).status, 400);
  assert.equal(h.created.length, 0);
});

test('provisioning rejects a pre-existing account', async () => {
  const h = harness({existing:true});
  assert.equal((await h.invite()).status, 409);
  assert.equal(h.created.length, 0);
  assert.equal(h.sent.length, 0);
});

test('retry resumes the same identity after role assignment fails', async () => {
  const h = harness({failFinalize:true});
  assert.equal((await h.invite()).status, 503);
  assert.equal(h.profile(), undefined);
  assert.equal((await h.invite()).status, 201);
  assert.equal(h.profile().id, userId);
  assert.equal(h.created.length, 1);
  assert.equal((await h.invite()).status, 201);
  assert.equal(h.sent.length, 1);
});

test('concurrent requests send a single setup email', async () => {
  const gate = Promise.withResolvers();
  const h = harness({sendGate:gate.promise});
  const first = h.invite().then(response => response);
  try {
    await h.sending;
    assert.equal((await h.invite()).status, 409);
    assert.equal(h.sent.length, 1);
  } finally {
    gate.resolve();
    assert.equal((await first).status, 201);
  }
});

test('an explicit setup email failure releases the claim for retry', async () => {
  const h = harness({failEmail:true});
  const failed = await h.invite();
  assert.equal(failed.status, 429);
  assert.equal(failed.body.error.code, 'SETUP_EMAIL_RATE_LIMIT');
  assert.match(failed.body.error.message,/inactive/i);
  assert.equal(h.profile(), undefined);
  assert.equal((await h.invite()).status, 201);
  assert.equal(h.sent.length, 2);
  assert.equal(h.created.length, 1);
});

for(const code of ['email_address_not_authorized','unexpected_failure'])test(`email delivery failure ${code} preserves a retryable invitation and explains SMTP`,async()=>{
 const h=harness({failEmail:true,emailErrorCode:code});const failed=await h.invite('admin');
 assert.equal(failed.status,503);assert.match(failed.body.error.message,/SMTP/);assert.match(failed.body.error.message,/Admin.*inactive/i);
 assert.equal(h.profile(),undefined);assert.equal((await h.invite('admin')).status,201);assert.equal(h.created.length,1);
});

test('a thrown email transport error releases its claim so the same invitation can be retried',async()=>{
 const h=harness({throwEmail:true});const failed=await h.invite();assert.equal(failed.status,503);assert.equal(failed.body.error.code,'SETUP_EMAIL_FAILED');
 assert.doesNotMatch(JSON.stringify(failed.body),/Fixture network/);assert.equal((await h.invite()).status,201);assert.equal(h.created.length,1);
});

test('a lost Auth response is recovered using the reserved identity marker', async () => {
  const h = harness({loseAuthResponse:true});
  assert.equal((await h.invite()).status, 201);
  assert.equal(h.profile().id, userId);
});
