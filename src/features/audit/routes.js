import { Router } from 'express';
import { ADMIN_ROLES, requireRole } from '../../middleware/auth.js';
import { paging, parse, z } from '../../middleware/validate.js';
import { AppError } from '../../lib/errors.js';
import { readCommand } from '../../lib/commands.js';
import { csv } from '../accounting/csv.js';

const filters = z.object({
  role: z.enum(['staff', 'admin', 'super_admin']).optional(),
  module: z.string().trim().regex(/^[a-z_]{1,30}$/).optional(),
  q: z.string().trim().max(120).optional()
});

const columns = Object.entries({
  id: 'Log ID', actor_name: 'User', actor_id: 'Actor ID', actor_role: 'Role', module: 'Module',
  action: 'Action', entity_type: 'Entity type', entity_id: 'Entity ID', created_at: 'Date & time (UTC)', result: 'Status'
}).map(([key, label]) => ({ key, label }));

function readAudit(req, page) {
  return readCommand(req, 'audit', { ...parse(filters, req.query), ...page });
}

export function auditRoutes() {
  const router = Router();
  router.use('/audit', requireRole(...ADMIN_ROLES));
  router.get('/audit', async (req, res) => {
    const data = await readAudit(req, paging(req.query));
    res.set('Cache-Control', 'private, no-store').json({ data });
  });
  router.get('/audit/export', async (req, res) => {
    const { rows, total } = await readAudit(req, { limit: 10001, offset: 0, export: true });
    if (total > 10000) throw new AppError(400, 'EXPORT_LIMIT', 'Apply filters to export up to 10,000 activities.');
    res.set('Cache-Control', 'private, no-store')
      .attachment('audit-logs.csv').type('text/csv').send(csv(rows, columns));
  });
  return router;
}
