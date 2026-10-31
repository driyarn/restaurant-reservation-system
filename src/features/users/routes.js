import { Router } from 'express';
import { z,parse,uuid,text,paging } from '../../middleware/validate.js';
import { requireRole } from '../../middleware/auth.js';
import { unwrap } from '../../lib/errors.js';
import { command } from '../../lib/commands.js';
export function userRoutes() {
  const r=Router();r.use('/users',requireRole('admin'));
  r.get('/users',async(req,res)=>{
    const {limit,offset}=paging(req.query);
    const result=await req.db.from('profiles').select('*',{count:'exact'}).order('created_at',{ascending:false}).range(offset,offset+limit-1);
    res.json({data:unwrap(result),meta:{total:result.count,limit,offset}});
  });
  r.patch('/users/:id',async(req,res)=>{
    const body=parse(z.object({role:z.enum(['customer','staff','admin']).optional(),active:z.boolean().optional(),reason:text(1000)}).strict().refine(v=>v.role!==undefined||v.active!==undefined),req.body);
    res.json({data:await command(req,'update_user',{...body,id:parse(uuid,req.params.id)})});
  });
  return r;
}
