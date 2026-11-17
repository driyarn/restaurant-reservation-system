export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production' || env.VERCEL === '1';
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');
  const appUrl = env.APP_URL || `http://localhost:${port}`;
  const origin = new URL(appUrl).origin;
  if (production && (!env.APP_URL || new URL(appUrl).protocol !== 'https:' || appUrl.replace(/\/$/, '') !== origin)) throw new Error('APP_URL must be an explicit HTTPS origin in production');
  const supabaseUrl = env.SUPABASE_URL || '';
  const supabasePublishableKey = env.SUPABASE_PUBLISHABLE_KEY || '';
  let legacyRole;
  try { legacyRole = JSON.parse(Buffer.from(supabasePublishableKey.split('.')[1], 'base64url').toString()).role; } catch {}
  if (supabasePublishableKey.startsWith('sb_secret_') || legacyRole === 'service_role') throw new Error('SUPABASE_PUBLISHABLE_KEY must not contain a server secret');
  if (production) for (const key of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY']) if (!env[key]) throw new Error(`${key} is required in production`);
  if (supabaseUrl && new URL(supabaseUrl).protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS');
  if (env.PAYMONGO_SECRET_KEY && !env.PAYMONGO_SECRET_KEY.startsWith('sk_test_')) throw new Error('Only PayMongo test keys are supported');
  const smtpPort=Number(env.SMTP_PORT||587);
  if(![465,587].includes(smtpPort))throw new Error('SMTP_PORT must be 465 or 587');
  if(env.SMTP_FROM&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(env.SMTP_FROM))throw new Error('SMTP_FROM must be an email address');
  if(/[\r\n]/.test(env.SMTP_FROM_NAME||''))throw new Error('SMTP_FROM_NAME must be a single line');
  return {
    port, appUrl: origin, supabaseUrl, production, vercel: env.VERCEL === '1',
    supabasePublishableKey,
    supabaseSecretKey: env.SUPABASE_SECRET_KEY || '',
    cronSecret: env.CRON_SECRET || '',
    smtp:{host:env.SMTP_HOST||'',port:smtpPort,user:env.SMTP_USER||'',password:env.SMTP_PASSWORD||'',from:env.SMTP_FROM||'',fromName:env.SMTP_FROM_NAME||'Krusty Krab',configured:Boolean(env.SMTP_HOST&&env.SMTP_USER&&env.SMTP_PASSWORD&&env.SMTP_FROM)},
    paymongoSecretKey: env.PAYMONGO_SECRET_KEY || '',
    paymongoWebhookSecret: env.PAYMONGO_WEBHOOK_SECRET || '',
    xenditSecretKey: env.XENDIT_SECRET_KEY || '',
    xenditWebhookToken: env.XENDIT_WEBHOOK_TOKEN || '',
    legacyPaymentsEnabled: Boolean(env.PAYMONGO_SECRET_KEY && env.PAYMONGO_WEBHOOK_SECRET && env.SUPABASE_SECRET_KEY),
    databaseConfigured: Boolean(supabaseUrl && env.SUPABASE_PUBLISHABLE_KEY),
    paymentsEnabled: Boolean(env.XENDIT_SECRET_KEY && env.XENDIT_WEBHOOK_TOKEN && env.SUPABASE_SECRET_KEY && new URL(appUrl).protocol === 'https:'),
  };
}
