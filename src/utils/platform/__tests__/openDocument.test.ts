// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { openDocument } from '../openDocument';

afterEach(() => {
  vi.restoreAllMocks();
});

function mockTab() {
  const tab = { close: vi.fn(), location: { replace: vi.fn() } };
  vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  return tab;
}

it('downloads an embedded Record of Advice without navigating to a data URI', async () => {
  const tab = mockTab();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await openDocument(async () => 'data:application/pdf;base64,JVBERg==', 'Advice.pdf');
  expect(click.mock.contexts[0]).toMatchObject({ download: 'Advice.pdf' });
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(tab.close).toHaveBeenCalled();
});

it('closes the temporary tab if the download URL is not HTTPS', async () => {
  const tab = mockTab();
  await expect(
    openDocument(async () => 'http://example.test/file', 'Advice.pdf'),
  ).rejects.toThrow();
  expect(tab.close).toHaveBeenCalled();
  expect(tab.location.replace).not.toHaveBeenCalled();
});
