import { randomBytes } from 'node:crypto';
import { AppError, unwrap } from '../../lib/errors.js';

export async function provisionUser({clients, actor, email, displayName, role, appUrl}) {
  if (!clients?.admin) {
    throw new AppError(503, 'NOT_CONFIGURED', 'Account provisioning is unavailable.');
  }
  const {admin, anonymous} = clients;
  const args = {p_actor_id: actor.id, p_email: email, p_display_name: displayName, p_role: role};
  const reserve = async () => unwrap(await admin.rpc('reserve_user_provisioning', args));
  let invitation = await reserve();
  if (invitation.completed) return invitation.completed;

  if (!invitation.user_id) {
    // The generated credential is never shown or retained. The recipient sets their own.
    await admin.auth.admin.createUser({
      email,
      password: randomBytes(32).toString('base64url') + 'aA1!',
      email_confirm: true,
      app_metadata: {operations_invitation_id: invitation.invitation_id},
      user_metadata: {display_name: displayName}
    });
    // Auth can commit even when its response is lost. Only the RPC can prove ownership.
    invitation = await reserve();
    if (invitation.completed) return invitation.completed;
    if (!invitation.user_id) {
      throw new AppError(503, 'AUTH_UNAVAILABLE', 'The account could not be created. Please try again.');
    }
  }

  const setupArgs = {
    p_actor_id: actor.id,
    p_email: email,
    p_invitation_id: invitation.invitation_id,
    p_user_id: invitation.user_id
  };
  const redirectTo = new URL('/?flow=recovery', appUrl).href;
  const setup = unwrap(await admin.rpc('claim_user_provisioning_setup', setupArgs));
  if (!setup.sent) {
    let error;
    try { ({error} = await anonymous.auth.resetPasswordForEmail(email, {redirectTo})); }
    catch { error = {code:'transport_unavailable'}; }
    unwrap(await admin.rpc('record_user_provisioning_setup', {
      ...setupArgs, p_claim_id: setup.claim_id, p_sent: !error
    }));
    if (error) {
      const pending=`The ${role==='admin'?'Admin':'Staff'} invitation is saved but inactive. Retry the same invitation after email delivery is available.`;
      if(error.code==='over_email_send_rate_limit')throw new AppError(429,'SETUP_EMAIL_RATE_LIMIT',`Email sending is rate-limited. Check the custom SMTP configuration or retry later. ${pending}`);
      throw new AppError(503, 'SETUP_EMAIL_FAILED', `The setup email could not be sent. Check the SMTP provider configuration. ${pending}`);
    }
  }

  return unwrap(await admin.rpc('complete_user_provisioning', {
    ...args,
    p_invitation_id: invitation.invitation_id
  }));
}
