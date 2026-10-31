import { z } from 'zod';
import { AppError } from '../lib/errors.js';
export { z };
export const uuid = z.uuid();
export const amount = z.number().int().positive().max(1000000000);
export const text = (max=500) => z.string().trim().min(1).max(max);
export function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(400,'VALIDATION_ERROR','Please correct the highlighted values.',result.error.issues.map(i=>({field:i.path.join('.'),message:i.message})));
  return result.data;
}
export function paging(query) {
  return parse(z.object({limit:z.coerce.number().int().min(1).max(200).default(50),offset:z.coerce.number().int().min(0).max(100000).default(0)}),{limit:query.limit,offset:query.offset});
}
