import { Router } from 'express';
import { z,parse,uuid,text,paging } from '../../middleware/validate.js';
import { ADMIN_ROLES,requireRole } from '../../middleware/auth.js';
import { unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
export function userRoutes() {
  const r=Router();
  r.get('/users',requireRole(...ADMIN_ROLES),async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('profiles').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(offset,offset+limit-1);
    const profiles=unwrap(result);
    const emails=profiles.length
      ? unwrap(await req.db.rpc('admin_user_emails',{p_ids:profiles.map(profile=>profile.id)}))
      : [];
    const emailById=new Map(emails.map(({id,email})=>[id,email]));
    const data=profiles.map(profile=>({...profile,email:emailById.get(profile.id)??null}));
    res.json({data,meta:{total:result.count,limit,offset}});
  });
  r.patch('/users/:id',requireRole('super_admin'),async(req,res)=>{
    const body=parse(z.object({role:z.enum(['staff','admin']).optional(),active:z.boolean().optional(),reason:text(1000)}).strict().refine(v=>v.role!==undefined||v.active!==undefined),req.body);
    res.json({data:await command(req,'update_user',{...body,id:parse(uuid,req.params.id)})});
  });
  return r;
}
