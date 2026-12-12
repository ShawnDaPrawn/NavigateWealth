/**
 * The service-role client the will builder reads and writes with: the `wills`
 * table and the `wills` bucket, both closed to everyone else.
 *
 * It is made when first used, so importing the function reads no credentials.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';

let client: ReturnType<typeof createClient> | undefined;

export function serviceClient(): ReturnType<typeof createClient> {
  client ??= createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  return client;
}
