import { Router } from 'express';
import {rateLimit} from 'express-rate-limit';
import { z,parse,uuid,text,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,requireRole } from '../../middleware/auth.js';
import { unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
import { provisionUser } from './provision.js';
import {deleteOperationsAccount} from './delete-service.js';
import {normalizeInvitationName,validInvitationName,invitationNameMessage} from '../../../public/js/invitation-name.js';
export function userRoutes({clients, config}) {
  const r=Router();
  r.get('/users/summary',requireRole(...ADMIN_ROLES),async(req,res)=>{
    const keys=[['total',null,null],['active',null,true],['staff','staff',null],['admin','admin',null]];
    const result=await Promise.all(keys.map(async([key,role,active])=>{
      let q=req.db.from('profiles').select('id',{count:'exact',head:true});
      if(role)q=q.eq('role',role);if(active!==null)q=q.eq('active',active);
      const rows=await q;unwrap(rows);return[key,rows.count||0];
    }));
    res.json({data:Object.fromEntries(result)});
  });
  r.get('/users',requireRole(...ADMIN_ROLES),async(req,res)=>{
    const {limit,offset}=paging(req.query);
    let query=req.db.from('profiles').select('*',{count:'exact'}).order('created_at',{ascending:false}).order('id').range(offset,offset+limit-1);
    if(req.query.role)query=query.eq('role',parse(z.enum(['customer','staff','admin','super_admin']),req.query.role));
    if(req.query.q){
      const rawTerm=parse(z.string().trim().min(1).max(120),req.query.q);
      const term=rawTerm.replace(/[%,().:"\\*]/g,' ').trim();
      if(rawTerm){
        const emails=unwrap(await req.db.rpc('admin_search_user_ids',{p_query:rawTerm}));
        const clauses=[];
        if(term)clauses.push(`display_name.ilike.%${term}%`);
        if(emails.length)clauses.push(`id.in.(${emails.map(row=>row.id).join(',')})`);
        if(clauses.length)query=query.or(clauses.join(','));
        else query=query.eq('id','00000000-0000-0000-0000-000000000000');
      }
    }
    const result=await query;
    const profiles=unwrap(result);
    const emails=profiles.length
      ? unwrap(await req.db.rpc('admin_user_emails',{p_ids:profiles.map(profile=>profile.id)}))
      : [];
    const emailById=new Map(emails.map(({id,email})=>[id,email]));
    const data=profiles.map(profile=>({...profile,email:emailById.get(profile.id)??null}));
    res.json({data,meta:{total:result.count,limit,offset}});
  });
  r.post('/users', requireRole('super_admin'), async (req, res) => {
    const {email, display_name: displayName, role} = parse(z.object({
      email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
      display_name: z.string().transform(normalizeInvitationName).refine(validInvitationName, invitationNameMessage),
      role: z.enum(['staff', 'admin'])
    }).strict(), req.body);
    const data = await provisionUser({clients, actor: req.actor, email, displayName, role, appUrl: config.appUrl});
    res.status(201).json({data});
  });
  r.patch('/users/:id',requireRole('super_admin'),async(req,res)=>{
    const body=parse(z.object({role:z.enum(['staff','admin']).optional(),active:z.boolean().optional(),reason:text(1000)}).strict().refine(v=>v.role!==undefined||v.active!==undefined),req.body);
    res.json({data:await command(req,'update_user',{...body,id:parse(uuid,req.params.id)})});
  });
  r.delete('/users/:id',requireRole('super_admin'),rateLimit({windowMs:15*60_000,limit:5,keyGenerator:req=>req.actor.id,standardHeaders:'draft-8',legacyHeaders:false,message:{error:{code:'RATE_LIMIT',message:'Too many anonymization attempts. Please wait 15 minutes before trying again.'}}}),async(req,res)=>{
    const {password,reason}=parse(z.object({password:z.string().min(1).max(1024),reason:text(1000).min(3)}).strict(),req.body);
    const userId=parse(uuid,req.params.id);
    res.json({data:await deleteOperationsAccount({clients,actor:req.actor,userId,password,reason})});
  });
  return r;
}
