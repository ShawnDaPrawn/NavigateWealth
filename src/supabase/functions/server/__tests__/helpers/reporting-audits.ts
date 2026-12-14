import { expect, it } from 'vitest';
import { get, read } from './reporting-contract.ts';
import { type StoredRow, fixtureId, serveExport } from './reporting-export-fixture.ts';

export const profile = (id: string, value: StoredRow['value'] = {}): StoredRow => ({
  key: 'user_profile:' + id + ':personal_info',
  value,
});
export const security = (id: string, value: StoredRow['value'] = {}): StoredRow => ({
  key: 'security:' + id,
  value,
});
export const auditBook = (size: number) =>
  Array.from({ length: size }, (_, i) => [
    profile(fixtureId(i), {
      firstName: 'Test ' + i,
      bankAccount: 'private',
      userId: 'wrong',
      _applicationMeta: { popiaConsent: true, extra: 'private' },
    }),
    security(fixtureId(i), { deleted: false, suspended: false, other: 'private' }),
  ])
    .flat()
    .reverse();

export function auditGuards(path: string) {
  it('requires an administrator before either read', async () => {
    expect((await get(path, 'client')).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });

  it.each(['security:', 'user_profile:'])('stops on a second-page %s failure', async (prefix) => {
    const calls = serveExport(auditBook(1001), {
      intercept: (page) =>
        page.prefix === prefix && page.cursor
          ? Response.json({ message: 'sensitive context' }, { status: 400 })
          : undefined,
    });
    const res = await get(path);
    expect(calls.filter((c) => c.prefix === prefix)).toHaveLength(2);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toMatch(/sensitive context|Test 0|"rows":/);
  });

  it.each([profile('same'), security('same')])(
    'refuses duplicate keys instead of silently picking one ($key)',
    async (row) => {
      serveExport([row, { key: row.key, value: { deleted: true } }, ...auditBook(1)]);
      const res = await get(path);
      expect(res.status).toBe(500);
      expect(await res.text()).not.toContain('"rows":');
    },
  );

  it.each([profile(''), security('')])('refuses an empty join identity ($key)', async (row) => {
    serveExport([row, ...auditBook(1)]);
    expect((await get(path)).status).toBe(500);
  });
}
