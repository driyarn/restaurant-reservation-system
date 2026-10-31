import { unwrap } from './errors.js';
export async function command(req, action, payload) {
  return unwrap(await req.db.rpc('app_command',{p_action:action,p_payload:payload}));
}
export async function readCommand(req,action,payload={}) {
  return unwrap(await req.db.rpc('app_read',{p_action:action,p_payload:payload}));
}
