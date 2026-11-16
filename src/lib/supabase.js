import { createClient } from '@supabase/supabase-js';
export function createClients(config) {
  if (!config.databaseConfigured) return null;
  const options = {auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
  return {
    anonymous:createClient(config.supabaseUrl,config.supabasePublishableKey,options),
    // Password confirmation must never replace the shared public client's session.
    forPasswordVerification() { return createClient(config.supabaseUrl,config.supabasePublishableKey,options); },
    forToken(token) { return createClient(config.supabaseUrl,config.supabasePublishableKey,{...options,global:{headers:{Authorization:`Bearer ${token}`}}}); },
    admin:config.supabaseSecretKey ? createClient(config.supabaseUrl,config.supabaseSecretKey,options) : null,
  };
}
