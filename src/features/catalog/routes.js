import { Router, raw } from 'express';
import { randomUUID } from 'node:crypto';
import { imageType, isDecodableImage, maxImageBytes } from '../../lib/images.js';
import { z,parse,text,uuid,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,requireRole,authMiddleware } from '../../middleware/auth.js';
import { AppError,unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';

const localImage=z.string().max(250).refine(value=>/^\/assets\/[A-Za-z0-9_.\/-]+$/.test(value)||value.startsWith('/api/package-images/')&&z.uuid().safeParse(value.slice('/api/package-images/'.length)).success,'Choose a package image.').nullable().optional();
const packageSchema=z.object({title:text(150),description:z.string().trim().max(3000).default(''),inclusions:z.array(text(300)).max(30).default([]),image_url:localImage,full_price_centavos:z.number().int().min(0).max(100000000),included_guests:z.number().int().min(1).max(1000),duration_minutes:z.number().int().min(30).max(1440),published:z.boolean().default(false)}).strict();
const resourceSchema=z.object({label:text(100),kind:z.enum(['table','private_room']),location:z.string().trim().max(150).default(''),capacity:z.number().int().min(1).max(1000),active:z.boolean().default(true)}).strict();
const eventSchema=z.object({package_id:uuid,resource_id:uuid.nullable().optional(),title:text(150),venue:text(150),starts_at:z.iso.datetime({offset:true}),ends_at:z.iso.datetime({offset:true}),capacity:z.number().int().min(1).max(10000),admission_price_centavos:z.number().int().min(0).max(100000000).optional(),published:z.boolean().default(false)}).strict();
const schemas={packages:packageSchema,resources:resourceSchema,events:eventSchema};
export function catalogRoutes(clients) {
  const router=Router();
  const bucket=()=>clients.admin.storage.from('website-content');
  router.get('/events/upcoming',async(req,res)=>{
    const db=req.db||clients?.anonymous;
    if(!db)throw new AppError(503,'NOT_CONFIGURED','Supabase is not configured.');
    const availability=unwrap(await db.rpc('availability',{p_payload:{}}));
    const ids=(availability.events||[]).filter(event=>Number(event.available_guests)>0).map(event=>event.event_id);
    const {limit,offset}=paging(req.query);
    if(!ids.length)return res.json({data:[],meta:{total:0,limit,offset}});
    const result=await db.from('events').select('*,packages(*),resources(*)',{count:'exact'}).in('id',ids).order('starts_at',{ascending:true}).order('id').range(offset,offset+limit-1);
    res.json({data:unwrap(result),meta:{total:result.count||0,limit,offset}});
  });
  router.post('/packages/images',requireRole('super_admin'),raw({type:'image/*',limit:maxImageBytes}),async(req,res)=>{
    const type=imageType(req.body);
    if(!type||!req.is(type)||!await isDecodableImage(req.body,type))throw new AppError(415,'INVALID_IMAGE','Upload a valid JPEG, PNG, or WebP up to 8192 pixels per side and 16 Mi pixels total.');
    if(!clients?.admin?.storage)throw new AppError(503,'CONTENT_UNAVAILABLE','Package image storage is unavailable.');
    const id=randomUUID();
    const result=await bucket().upload(`packages/${id}`,req.body,{contentType:type,upsert:false});
    if(result.error)throw new AppError(503,'CONTENT_UNAVAILABLE','Package image storage is unavailable.');
    res.status(201).json({data:{image_url:`/api/package-images/${id}`}});
  });
  router.get('/package-images/:id',(req,res,next)=>req.headers.authorization?authMiddleware(clients)(req,res,next):next(),async(req,res)=>{
    const missing=()=>new AppError(404,'NOT_FOUND','This package image is unavailable.');
    const {id}=req.params;
    if(!z.uuid().safeParse(id).success||!clients?.admin?.storage)throw missing();
    const db=req.db||clients?.anonymous;
    if(!db)throw missing();
    let q=db.from('packages').select('id').eq('image_url',`/api/package-images/${id}`);
    if(req.actor?.role!=='super_admin')q=q.eq('published',true).eq('archived',false);
    if(!unwrap(await q.limit(1).maybeSingle()))throw missing();
    const {data,error}=await bucket().download(`packages/${id}`);
    if(error||!data)throw missing();
    const bytes=Buffer.from(await data.arrayBuffer());
    const type=imageType(bytes);if(!type)throw missing();
    res.type(type).send(bytes);
  });
  for(const table of Object.keys(schemas)) {
    router.get(`/${table}`,async(req,res)=>{
      const db=req.db || clients?.anonymous;
      if(!db)throw new AppError(503,'NOT_CONFIGURED','Supabase is not configured.');
      const {limit,offset}=paging(req.query);
      let q=db.from(table).select(table==='events'?'*,packages(*),resources(*)':'*',{count:'exact'}).order(table==='events'?'starts_at':'created_at',{ascending:table==='events'}).order('id').range(offset,offset+limit-1);
      const managementRead=req.actor?.role==='super_admin'&&req.query.include_archived==='true';
      if(!managementRead)q=q.eq('archived',false);
      if(table==='resources'&&req.query.active==='true')q=q.eq('active',true);
      if(table!=='resources'&&req.query.published==='true')q=q.eq('published',true);
      if(managementRead&&req.query.status){const status=parse(z.enum(['active','archived','all']),req.query.status);if(status!=='all')q=q.eq('archived',status==='archived');}
      if(req.query.q){const term=parse(z.string().trim().min(1).max(120),req.query.q).replace(/[%,()"\\]/g,' ').trim();if(term)q=q.ilike(table==='resources'?'label':'title',`%${term}%`);}
      if(!ADMIN_ROLES.includes(req.actor?.role))q=q.eq(table==='resources'?'active':'published',true);
      const result=await q;const data=unwrap(result);
      res.json({data,meta:{total:result.count,limit,offset}});
    });
    router.post(`/${table}`,requireRole('super_admin'),async(req,res)=>{
      const body=parse(schemas[table],req.body);
      if(table==='packages'&&body.image_url===null)body.image_url='';
      if(table==='packages')Object.assign(body,{pricing_model:'flat',unit_price_centavos:0,min_guests:1,max_guests:1000});
      const data=table==='events'?await command(req,'upsert_event',body):unwrap(await req.db.from(table).insert(body).select().single());
      res.status(201).json({data});
    });
    router.patch(`/${table}/:id`,requireRole('super_admin'),async(req,res)=>{
      const id=parse(uuid,req.params.id);
      const validated=parse(schemas[table].partial().refine(v=>Object.keys(v).length>0),req.body);
      // Zod defaults also apply inside optional schemas. PATCH must change only
      // supplied fields, or renaming an offering could silently unpublish it.
      const body=Object.fromEntries(Object.keys(req.body).map(k=>[k,validated[k]]));
      if(table==='packages'&&body.image_url===null)body.image_url='';
      if(table==='packages'&&(body.full_price_centavos!==undefined||body.included_guests!==undefined)){
        if(body.full_price_centavos===undefined||body.included_guests===undefined)throw new AppError(400,'INVALID','Configure both full price and included guests.');
        body.pricing_model='flat';
      }
      let data;
      if(table==='events') {
        const old=unwrap(await req.db.from(table).select('package_id,resource_id,title,venue,starts_at,ends_at,capacity,published,admission_price_centavos').eq('id',id).single());
        data=await command(req,'upsert_event',{...old,...body,id});
      }else data=unwrap(await req.db.from(table).update(body).eq('id',id).select().single());
      res.json({data});
    });
    router.post(`/${table}/:id/unarchive`,requireRole('super_admin'),async(req,res)=>{
      const id=parse(uuid,req.params.id);
      const {reason}=parse(z.object({reason:text(1000).min(3)}).strict(),req.body);
      res.json({data:await command(req,'unarchive_record',{table,id,reason})});
    });
    router.delete(`/${table}/:id`,requireRole('super_admin'),async(req,res)=>res.json({data:await command(req,'archive_record',{table,id:parse(uuid,req.params.id),reason:'Archived from catalog management'})}));
  }
  router.get('/availability',async(req,res)=>{
    const db=req.db || clients?.anonymous;
    if(!db)throw new AppError(503,'NOT_CONFIGURED','Supabase is not configured.');
    const payload=parse(z.object({starts_at:z.iso.datetime({offset:true}).optional(),ends_at:z.iso.datetime({offset:true}).optional(),event_id:uuid.optional(),resource_id:uuid.optional()}).strict(),req.query);
    res.json({data:unwrap(await db.rpc('availability',{p_payload:payload}))});
  });
  return router;
}
