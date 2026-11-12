export function loadConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535');
  const appUrl = env.APP_URL || `http://localhost:${port}`;
  const origin = new URL(appUrl).origin;
  const supabaseUrl = env.SUPABASE_URL || '';
  if (supabaseUrl && new URL(supabaseUrl).protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS');
  if (env.PAYMONGO_SECRET_KEY && !env.PAYMONGO_SECRET_KEY.startsWith('sk_test_')) throw new Error('Only PayMongo test keys are supported');
  return {
    port, appUrl: origin, supabaseUrl,
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || '',
    supabaseSecretKey: env.SUPABASE_SECRET_KEY || '',
    paymongoSecretKey: env.PAYMONGO_SECRET_KEY || '',
    paymongoWebhookSecret: env.PAYMONGO_WEBHOOK_SECRET || '',
    xenditSecretKey: env.XENDIT_SECRET_KEY || '',
    xenditWebhookToken: env.XENDIT_WEBHOOK_TOKEN || '',
    legacyPaymentsEnabled: Boolean(env.PAYMONGO_SECRET_KEY && env.PAYMONGO_WEBHOOK_SECRET && env.SUPABASE_SECRET_KEY),
    databaseConfigured: Boolean(supabaseUrl && env.SUPABASE_PUBLISHABLE_KEY),
    paymentsEnabled: Boolean(env.XENDIT_SECRET_KEY && env.XENDIT_WEBHOOK_TOKEN && env.SUPABASE_SECRET_KEY && new URL(appUrl).protocol === 'https:'),
  };
}
