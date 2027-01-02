import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVERY_ADMIN, modulesFor, namesAFunction } from '../admin-modules.ts';

const main = (method: string, address: string) =>
  modulesFor(method, `/make-server-91ed8379${address}`);

describe('modulesFor', () => {
  it('covers an address and everything under it', () => {
    expect(main('GET', '/clients')).toEqual(['clients']);
    expect(main('DELETE', '/clients/c-1/documents/d-1')).toEqual(['clients']);
  });

  it('goes by the longest address that fits', () => {
    expect(main('POST', '/admin/onboarding/add')).toEqual(['clients']);
    expect(main('GET', '/admin/applications')).toEqual(['applications']);
    expect(main('GET', '/admin/stats')).toBe(EVERY_ADMIN);
  });

  it('takes an entry with a method as that one route', () => {
    expect(main('GET', '/clients/c-1')).toEqual(['clients', 'advice-engine']);
    expect(main('PUT', '/clients/c-1')).toEqual(['clients']);
    expect(main('GET', '/clients/c-1/profile')).toEqual(['clients']);
    expect(main('GET', '/communication/groups')).toContain('esign');
    expect(main('POST', '/communication/groups')).not.toContain('esign');
  });

  it('lets a Record of Advice go out for signature without E-Sign, and nothing more of it', () => {
    expect(main('POST', '/esign/envelopes/upload')).toContain('advice-engine');
    expect(main('POST', '/esign/envelopes/e-1/invites')).toContain('advice-engine');
    expect(main('GET', '/esign/envelopes/e-1/download')).toContain('advice-engine');
    for (const other of ['/esign/envelopes', '/esign/envelopes/e-1', '/esign/templates']) {
      expect(main('GET', other)).toEqual(['esign', 'clients']);
    }
    expect(main('POST', '/esign/envelopes/e-1/recall')).toEqual(['esign', 'clients']);
  });

  it('reads a HEAD request as the GET that answers it', () => {
    expect(main('HEAD', '/clients/c-1')).toEqual(main('GET', '/clients/c-1'));
  });

  it('does not take the start of a name for the name', () => {
    expect(main('GET', '/newsletter-studio/dashboard')).toEqual(['newsletter']);
    expect(main('GET', '/clientsx')).toBeUndefined();
  });

  it('knows the functions beside the main one by their own name', () => {
    expect(modulesFor('GET', '/funds/drafts')).toEqual(['product-management']);
    expect(main('GET', '/funds/drafts')).toBeUndefined();
  });

  it('has no answer for an address nobody entered, which closes it', () => {
    expect(main('GET', '/something-new')).toBeUndefined();
    expect(modulesFor('GET', '/')).toBeUndefined();
  });
});

describe('namesAFunction', () => {
  // A function it does not know would be let through on the role alone.
  it.each(readdirSync('supabase/functions'))('knows %s', (name) => {
    expect(namesAFunction(`/${name}/anything`)).toBe(true);
  });

  it('tells a router asked by itself, as most tests do', () => {
    expect(namesAFunction('/')).toBe(false);
    expect(namesAFunction('/tasks/all')).toBe(false);
  });
});
