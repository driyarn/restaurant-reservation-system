import { AppError, unwrap } from '../lib/errors.js';
export const ADMIN_ROLES = ['admin', 'super_admin'];
export const OPERATIONAL_ROLES = ['staff', ...ADMIN_ROLES];

export function authMiddleware(clients) {
  return async (req,res,next) => {
    try {
      const match = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '');
      if (!match) throw new AppError(401,'UNAUTHENTICATED','Please sign in to continue.');
      if (!clients) throw new AppError(503,'NOT_CONFIGURED','Supabase is not configured.');
      const db = clients.forToken(match[1]);
      const {data,error} = await db.auth.getUser(match[1]);
      if (error || !data?.user) throw new AppError(401,'UNAUTHENTICATED','Your session has expired. Please sign in again.');
      const profile = unwrap(await db.from('profiles').select('*').eq('id',data.user.id).maybeSingle());
      if (!profile?.active) {
        // RLS deliberately hides inactive profiles. A verified identity may
        // receive a recovery signal, never authorization, through this lookup.
        const recoveryProfile=profile|| (clients.admin ? unwrap(await clients.admin.from('profiles')
          .select('id,role,active,deleted_at,deletion_requested_at,delete_after').eq('id',data.user.id).maybeSingle()) : null);
        if(recoveryProfile?.active===false&&recoveryProfile.role==='customer'&&!recoveryProfile.deleted_at&&recoveryProfile.deletion_requested_at&&Date.parse(recoveryProfile.delete_after)>Date.now()) {
          throw new AppError(403,'ACCOUNT_RESTORE_AVAILABLE','This account is deactivated and is within its recovery period.');
        }
        throw new AppError(403,'INACTIVE_ACCOUNT','This account is inactive or has no profile.');
      }
      req.actor = {...profile,email:data.user.email,accessToken:match[1]};
      req.db = db;
      next();
    } catch(e) { next(e); }
  };
}
export function requireRole(...roles) {
  return (req,res,next) => roles.includes(req.actor?.role) ? next() : next(new AppError(403,'FORBIDDEN','You do not have permission for this operation.'));
}
