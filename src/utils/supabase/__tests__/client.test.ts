// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { createClient, getSupabaseClient, getSupabaseUrl, getAnonKey } from '../client';

const create = vi.hoisted(() => vi.fn(() => ({})));
vi.mock('@supabase/supabase-js', () => ({ createClient: create }));
vi.mock('../info', () => ({ supabaseUrl: 'https://db.example.org', publicAnonKey: 'test-public' }));

it('shares the browser session and uses the same public connection settings for direct calls', () => {
  const client = createClient();
  expect(getSupabaseClient()).toBe(client);
  expect(create).toHaveBeenCalledOnce();
  expect(getSupabaseUrl()).toBe('https://db.example.org');
  expect(getAnonKey()).toBe('test-public');
  expect(create).toHaveBeenCalledWith(
    getSupabaseUrl(),
    getAnonKey(),
    expect.objectContaining({
      auth: expect.objectContaining({
        persistSession: true,
        autoRefreshToken: true,
        storage: window.localStorage,
      }),
    }),
  );
});
