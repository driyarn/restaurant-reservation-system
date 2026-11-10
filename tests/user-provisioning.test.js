import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';

const email = 'new@example.test';
const invitationId = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const userId = '33333333-3333-4333-8333-333333333333';
const ok = data => ({data, error: null});

function harness({actorRole = 'super_admin', existing = false, failFinalize = false, loseAuthResponse = false} = {}) {
  let identity = existing ? {id:userId, email} : null;
  let profile;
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
      assert.equal(name, 'complete_user_provisioning');
      assert.equal(args.p_invitation_id, invitationId);
      if (failFinalize) {
        failFinalize = false;
        return {error:{message:'Database unavailable'}};
      }
      assert.equal(sent.length > 0, true);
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
  return {invite, created, sent, profile:() => profile};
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
  assert.equal(h.sent.length, 2);
});

test('a lost Auth response is recovered using the reserved identity marker', async () => {
  const h = harness({loseAuthResponse:true});
  assert.equal((await h.invite()).status, 201);
  assert.equal(h.profile().id, userId);
});
