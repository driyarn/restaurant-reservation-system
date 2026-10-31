export class AppError extends Error {
  constructor(status, code, message, fields) { super(message); this.status = status; this.code = code; this.fields = fields; }
}
export function databaseError(error) {
  if (!error) return;
  const message = error.message || '';
  const prefixes = {FORBIDDEN:403, NOT_FOUND:404, CONFLICT:409, INVALID:400, REVIEW_REQUIRED:422};
  const prefix = Object.keys(prefixes).find(k => message.startsWith(k));
  if (prefix) throw new AppError(prefixes[prefix], prefix, message.replace(/^[A-Z_]+:?\s*/,''));
  if (error.code === '23505' || error.code === '23P01') throw new AppError(409,'CONFLICT','This operation conflicts with an existing record.');
  if (error.code === '23503' || error.code === '23514' || error.code === '22P02') throw new AppError(400,'INVALID','Please check the selected records and values.');
  if (error.code === '42501') throw new AppError(403,'FORBIDDEN','You do not have permission for this operation.');
  throw new AppError(503,'DATABASE_ERROR','The database could not complete this request. Please try again.');
}
export function unwrap(result) { databaseError(result.error); return result.data; }
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') error = new AppError(400,'INVALID_JSON','Request body must be valid JSON.');
  if (error.type === 'entity.too.large') error = new AppError(413,'TOO_LARGE','Request body is too large.');
  const status = error.status || 500;
  res.status(status).json({error:{code:error.code || 'INTERNAL_ERROR',message: status === 500 ? 'An unexpected error occurred.' : error.message,...(error.fields ? {fields:error.fields} : {})}});
}
