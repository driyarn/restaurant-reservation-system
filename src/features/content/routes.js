import { randomUUID } from 'node:crypto';
import { Router, raw } from 'express';
import { imageType, isDecodableImage, maxImageBytes } from '../../lib/images.js';
import { AppError, unwrap } from '../../lib/errors.js';
import { authMiddleware, requireRole } from '../../middleware/auth.js';
import { parse, z, paging } from '../../middleware/validate.js';
import { contentDefaults, imageSlots, textSlots } from '../../../public/js/website-content.js';

const settings = '/settings/content';
const bucketName = 'website-content';
const revision = z.number().int().min(0).max(2147483647);
const assetId = z.uuid();
const publishedColumns = 'published_revision,published_text,published_images';
const draftColumns = 'draft_revision,draft_text,draft_images,published_at,publisher_name';
const unavailable = () => new AppError(503, 'CONTENT_UNAVAILABLE', 'Website content storage is unavailable.');

const textPatch = z.strictObject(Object.fromEntries(Object.entries(textSlots).map(([key, slot]) => {
  let schema = z.string().trim().min(1).max(slot.max);
  if (slot.type === 'email') schema = schema.email().regex(/^[A-Z0-9._+-]+@[A-Z0-9.-]+$/i);
  if (slot.type === 'tel') schema = schema.regex(/^\+?[\d ().-]+$/).refine(value => value.replace(/\D/g, '').length >= 7);
  schema = schema.refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    && (slot.multiline || !/[\t\r\n]/u.test(value)), 'Enter plain text.');
  return [key, schema.optional()];
}))).refine(value => Object.keys(value).length > 0, 'Enter at least one text value.');

function snapshot(row, kind) {
  const prefix = kind === 'draft' ? settings : '/content';
  return {
    revision: row?.[kind + '_revision'] ?? 0,
    text: Object.fromEntries(Object.entries(contentDefaults.text).map(([key, value]) =>
      [key, row?.[kind + '_text']?.[key] ?? value])),
    images: Object.fromEntries(Object.entries(contentDefaults.images).map(([key, value]) => {
      const id = row?.[kind + '_images']?.[key];
      return [key, assetId.safeParse(id).success ? `/api${prefix}/media/${key}/${id}` : value];
    }))
  };
}

function editorState(row) {
  return {
    draft: snapshot(row, 'draft'), published: snapshot(row, 'published'),
    publishedAt: row.published_at, publisherName: row.publisher_name
  };
}

export function contentRoutes(clients) {
  const router = Router();
  const db = clients?.admin;
  const bucket = () => db.storage.from(bucketName);
  const read = async columns => unwrap(await db.from('website_content').select(columns).eq('id', true).single());
  const noStore = (req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); };
  const instant = z.iso.datetime({ offset: true }).nullable().default(null);
  const promotion = z.strictObject({
    title: z.string().trim().min(1).max(120), message: z.string().trim().min(1).max(2000),
    audience: z.enum(['public', 'customer', 'staff_admin']), status: z.enum(['draft', 'published', 'archived']),
    placement: z.enum(['announcement', 'package', 'event']), target_id: z.uuid().nullable().default(null),
    starts_at: instant, ends_at: instant
  }).refine(v => !v.starts_at || !v.ends_at || Date.parse(v.ends_at) > Date.parse(v.starts_at), 'End must be after start.');
  router.get('/content/promotions', noStore, (req, res, next) => {
    if (req.headers.authorization) return authMiddleware(clients)(req, res, next);
    next();
  }, async (req, res) => {
    if (!db) return res.json({ data: [] });
    // The existing customer audience now includes signed-out guests. A supplied
    // session must still pass authentication above. Internal copy is restricted
    // to the verified Staff/Admin profile, never query parameters.
    const result = await db.rpc('read_promotional_content', {
      p_customer: !req.actor || req.actor.role === 'customer',
      p_staff_admin: ['staff', 'admin'].includes(req.actor?.role)
    });
    if (['42883', 'PGRST202'].includes(result.error?.code)) return res.json({ data: [] });
    res.json({ data: unwrap(result) });
  });
  for (const [resource, kind] of [['announcements', 'announcement'], ['boosts', 'boost']]) {
    const base = '/settings/' + resource;
    router.use(base, noStore, requireRole('super_admin'), (req, res, next) => db ? next() : next(unavailable()));
    router.get(base, async (req, res) => {
      const {limit,offset}=paging(req.query),now=new Date().toISOString();
      let query=db.from('promotional_content').select('*',{count:'exact'}).eq('kind',kind).order('created_at',{ascending:false}).order('id').range(offset,offset+limit-1);
      if(req.query.q){const term=parse(z.string().trim().min(1).max(120),req.query.q).replace(/[%,().:"\\*]/g,' ').trim();if(term)query=query.or(`title.ilike.%${term}%,message.ilike.%${term}%`);}
      if(req.query.archived==='true')query=query.eq('status','archived');
      else {
        const status=parse(z.enum(['All','Live','Scheduled','Expired','Draft']).default('All'),req.query.status||'All');
        if(status==='Draft')query=query.eq('status','draft');
        else if(status==='Live')query=query.eq('status','published').or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gt.${now}`);
        else if(status==='Scheduled')query=query.eq('status','published').gt('starts_at',now);
        else if(status==='Expired')query=query.eq('status','published').lte('ends_at',now);
        else query=query.neq('status','archived');
      }
      const result=await query;
      res.json({data:unwrap(result),meta:{total:result.count||0,limit,offset}});
    });
    router.get(base+'/summary',async(req,res)=>{
      const now=new Date().toISOString();
      const counts=await Promise.all([
        ['Live',q=>q.eq('status','published').or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gt.${now}`)],
        ['Scheduled',q=>q.eq('status','published').gt('starts_at',now)],
        ['Expired',q=>q.eq('status','published').lte('ends_at',now)],
        ['Draft',q=>q.eq('status','draft')],['Archived',q=>q.eq('status','archived')]
      ].map(async([key,apply])=>{const result=await apply(db.from('promotional_content').select('id',{count:'exact',head:true}).eq('kind',kind));unwrap(result);return[key,result.count||0];}));
      res.json({data:Object.fromEntries(counts)});
    });
    const save = async (req, res) => {
      const body = parse(promotion, req.body);
      if (kind === 'announcement' ? body.placement !== 'announcement' || body.target_id !== null : body.placement === 'announcement' || !body.target_id) {
        throw new AppError(400, 'INVALID', 'Choose a valid promotion placement and target.');
      }
      const id = req.params.id ? parse(z.uuid(), req.params.id) : null;
      res.status(id ? 200 : 201).json({ data: unwrap(await db.rpc('change_promotional_content', {
        p_actor: req.actor.id, p_id: id, p_kind: kind, p_action: 'save', p_content: body
      })) });
    };
    router.post(base, save);
    router.put(base + '/:id', save);
    router.delete(base + '/:id', async (req, res) => {
      res.json({ data: unwrap(await db.rpc('change_promotional_content', {
        p_actor: req.actor.id, p_id: parse(z.uuid(), req.params.id), p_kind: kind, p_action: 'archive', p_content: {}
      })) });
    });
  }
  async function change(actor, version, action, text = {}, images = {}) {
    return unwrap(await db.rpc('change_website_content', {
      p_actor: actor.id, p_revision: version, p_action: action, p_text: text, p_images: images
    }));
  }

  router.get('/content', noStore, async (req, res) => {
    const result = db && await db.from('website_content').select(publishedColumns).eq('id', true).single();
    // The preceding deployment remains runnable before the migration is installed.
    if (result?.error && !['42P01', 'PGRST205'].includes(result.error.code)) unwrap(result);
    res.json({ data: snapshot(result?.data, 'published') });
  });
  router.use(settings, noStore, requireRole('super_admin'), (req, res, next) => db ? next() : next(unavailable()));
  router.get(settings, async (req, res) => {
    res.json({ data: editorState(await read(`${publishedColumns},${draftColumns}`)) });
  });
  router.put(settings + '/draft', async (req, res) => {
    const body = parse(z.strictObject({ revision, text: textPatch }), req.body);
    res.json({ data: editorState(await change(req.actor, body.revision, 'save', body.text)) });
  });
  router.post(settings + '/publish', async (req, res) => {
    const body = parse(z.strictObject({ revision }), req.body);
    res.json({ data: editorState(await change(req.actor, body.revision, 'publish')) });
  });

  router.put(settings + '/images/:slot', raw({ type: 'image/*', limit: maxImageBytes }), async (req, res) => {
    const { slot } = req.params;
    if (!Object.hasOwn(imageSlots, slot)) throw new AppError(400, 'INVALID', 'Choose an image slot.');
    const version = parse(z.string().regex(/^\d{1,10}$/).transform(Number).pipe(revision), req.query.revision);
    const type = imageType(req.body);
    if (!type || !req.is(type) || !await isDecodableImage(req.body, type)) {
      throw new AppError(415, 'INVALID_IMAGE', 'Upload a valid JPEG, PNG, or WebP up to 8192 pixels per side and 16 Mi pixels total.');
    }
    const id = randomUUID();
    const path = `${slot}/${id}`;
    if ((await bucket().upload(path, req.body, { contentType: type })).error) throw unavailable();
    try {
      const row = await change(req.actor, version, 'save', {}, { [slot]: id });
      res.json({ data: editorState(row) });
    } catch (error) {
      // A transport failure may occur after the database committed the pointer.
      if ([400, 403, 409].includes(error.status)) await bucket().remove([path]).catch(() => {});
      throw error;
    }
  });

  function serveImage(kind) {
    return async (req, res) => {
      const { slot, id } = req.params;
      const missing = () => new AppError(404, 'NOT_FOUND', 'This image is unavailable.');
      if (!db || !Object.hasOwn(imageSlots, slot) || !assetId.safeParse(id).success) throw missing();
      const column = kind + '_images';
      const result = await db.from('website_content').select(column).eq('id', true).single();
      if (['42P01', 'PGRST205'].includes(result.error?.code)) throw missing();
      if (unwrap(result)?.[column]?.[slot] !== id) throw missing();
      const { data, error } = await bucket().download(`${slot}/${id}`);
      if (error || !data) throw missing();
      const bytes = Buffer.from(await data.arrayBuffer());
      const type = imageType(bytes);
      if (!type) throw missing();
      res.type(type).send(bytes);
    };
  }
  router.get('/content/media/:slot/:id', noStore, serveImage('published'));
  router.get(settings + '/media/:slot/:id', serveImage('draft'));
  return router;
}
