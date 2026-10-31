import { z,uuid,text } from '../../middleware/validate.js';
export const bookingSchema=z.object({kind:z.enum(['table','event','package']),guests:z.number().int().min(1).max(1000),idempotency_key:text(150),notes:z.string().trim().max(2000).optional(),customer_id:uuid.optional(),event_id:uuid.optional(),package_id:uuid.optional(),resource_id:uuid.optional(),starts_at:z.iso.datetime({offset:true}).optional(),ends_at:z.iso.datetime({offset:true}).optional()}).strict().superRefine((v,ctx)=>{
  if(v.kind==='event'&&!v.event_id)ctx.addIssue({code:'custom',path:['event_id'],message:'Choose an event.'});
  if(v.kind!=='event'&&(!v.resource_id||!v.starts_at))ctx.addIssue({code:'custom',path:['resource_id'],message:'Choose an available space and date.'});
  if(v.kind==='package'&&!v.package_id)ctx.addIssue({code:'custom',path:['package_id'],message:'Choose a package.'});
});
export const bookingPatch=z.object({guests:z.number().int().min(1).max(1000).optional(),starts_at:z.iso.datetime({offset:true}).optional(),resource_id:uuid.optional(),notes:z.string().trim().max(2000).optional()}).strict().refine(v=>Object.keys(v).length>0);
