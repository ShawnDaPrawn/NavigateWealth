// The Edge deploy bundles the entrypoint without the local Deno import map.
// Keep the SDK version here so deployed imports and offline tests use the same SDK.
export { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.50.0';
