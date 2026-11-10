import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { loadConfig } from '../src/config.js';
import { unwrap } from '../src/lib/errors.js';

const args = process.argv.slice(2);
const usage = 'Usage: npm run bootstrap-super-admin -- your-confirmed-email@example.com';
const email = z.email().max(254).safeParse(args[0]?.trim().toLowerCase());

if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (args.length !== 1 || !email.success) {
  console.error(usage);
  process.exitCode = 1;
} else {
  try {
    const {supabaseUrl, supabaseSecretKey} = loadConfig();
    if (!supabaseUrl || !supabaseSecretKey) {
      throw new Error('Set SUPABASE_URL and server-only SUPABASE_SECRET_KEY first.');
    }
    const admin = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {persistSession: false, autoRefreshToken: false}
    });
    unwrap(await admin.rpc('bootstrap_super_admin', {p_email: email.data}));
    console.log('Super Admin configured. Sign in with the verified account to confirm access.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
