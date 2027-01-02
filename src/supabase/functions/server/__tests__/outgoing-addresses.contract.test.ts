/**
 * What the server asks for, and who named the address
 * ===================================================
 *
 * Nearly every address the server asks is written in its code. One that a person, an agent,
 * a feed or a page names can point inwards, at this machine or at the cloud's metadata, so
 * it goes through `fetchPublic` (`ssrf-guard.ts`). Two downloads did not (January 2027),
 * and nothing had noticed.
 *
 * WHEN THIS FAILS
 * ---------------
 * Use `fetchPublic` and `readUpTo` for the new request. Only where the address is our own
 * or a provider's, or is checked in another way, name it below with the reason.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

const FUNCTIONS = resolve(import.meta.dirname, '../..');
const SETTING = 'a setting of the server, kept with its secrets';
const OWN_STORE = 'an address our own file store signed';
const CHECKED = 'checked before every request, and no redirect is followed unseen';

const KNOWN: Record<string, string> = {
  'notifications/fcm.ts: fetch handed on': 'Google’s address, which is written in that file',
  'server/agent-hub-forward.ts: hubResourceUrl': 'our own agent-hub function',
  'server/ai-model-config.ts: `${getSubqBaseUrl()}/chat/completions`': SETTING,
  "server/broker-ops-jobs.ts: apiBase + '/repos/' + repo + '/actions/workflows/broker-report-worker.yml/dispatches'":
    SETTING,
  'server/buffer-service.ts: getApiUrl()': SETTING,
  'server/email-transport-ses.ts: signed.url': 'Amazon’s address for the region that is set',
  'server/integrations-portal-agent.ts: `${options.apiBase}/models/${encodeURIComponent(options.model)}:generateContent`':
    SETTING,
  'server/integrations-portal-brain.ts: `${options.apiBase}/models/${encodeURIComponent(options.model)}:generateContent`':
    SETTING,
  'server/integrations-portal-runtime.ts: `${apiBase}/repos/${repo}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`':
    SETTING,
  'server/kb-link-fetcher.ts: url': CHECKED,
  'server/linkedin-service.ts: uploadUrl': 'where LinkedIn says the picture goes',
  'server/quality-issue-sourcemaps.ts: fetch handed on': 'only files of our own website',
  'server/resources-zip-service.ts: file.url': CHECKED,
  'server/resources-zip-service.ts: signData.signedUrl': OWN_STORE,
  'server/resources-zip-service.ts: uploadData.signedUrl': OWN_STORE,
  'server/site-rebuild-trigger.ts: url': SETTING,
  'server/ssrf-guard.ts: url': CHECKED,
  'server/webhook-service.ts: sub.url': CHECKED,
};

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** `'https://…'`, or a constant of the file such as `${STRIPE_BASE}/v1`. */
const WRITTEN = /^(['"`]https:\/\/|`\$\{[A-Z][A-Z0-9_]+\}|[A-Z][A-Z0-9_]+$)/;

const enclosing = (node: ts.Node): ts.Node =>
  ts.isFunctionLike(node) || ts.isSourceFile(node) ? node : enclosing(node.parent);

/** Every value that `name` gets in the function that makes the request. */
function valuesOf(name: string, within: ts.Node): string[] {
  const values: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === name)
      values.push(node.initializer?.getText() ?? '');
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.left.getText() === name
    )
      values.push(node.right.getText());
    ts.forEachChild(node, visit);
  };
  visit(within);
  return values;
}

/** The addresses in a file's requests that are not written in the code. */
function namedElsewhere(text: string): string[] {
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === 'fetch') {
      const { parent } = node;
      if (ts.isCallExpression(parent) && parent.expression === node) {
        const address = parent.arguments[0]?.getText() ?? '';
        const values = valuesOf(address, enclosing(parent));
        const written =
          values.length > 0 ? values.every((v) => WRITTEN.test(v)) : WRITTEN.test(address);
        if (!written) found.add(address.replace(/\s+/g, ' '));
      } else if (ts.isBinaryExpression(parent) || ts.isParameter(parent)) {
        found.add('fetch handed on');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('a.ts', text, ts.ScriptTarget.Latest, true));
  return [...found];
}

describe('outgoing requests', () => {
  it('go to an address in the code, to one named below, or through fetchPublic', () => {
    const found = sources(FUNCTIONS).flatMap((file) =>
      namedElsewhere(readFileSync(file, 'utf8')).map(
        (address) => `${relative(FUNCTIONS, file).replaceAll('\\', '/')}: ${address}`,
      ),
    );
    expect(
      found.filter((request) => !(request in KNOWN)),
      'Ask for an address that somebody else names with fetchPublic (ssrf-guard.ts)',
    ).toEqual([]);
    expect(
      Object.keys(KNOWN).filter((request) => !found.includes(request)),
      'These are gone: take them off the list',
    ).toEqual([]);
  });

  it('notices an address that is sent in, however it is passed on', () => {
    expect(namedElsewhere('const get = (sent: string) => fetch(sent);')).toEqual(['sent']);
    expect(
      namedElsewhere('async function get(sent: string) { const url = sent; await fetch(url); }'),
    ).toEqual(['url']);
    expect(
      namedElsewhere(
        "async function get(next: string) { let url = 'https://a.example/'; url = next; await fetch(url); }",
      ),
    ).toEqual(['url']);
    expect(namedElsewhere('const get = (url: string, ask = fetch) => ask(url);')).toEqual([
      'fetch handed on',
    ]);
    expect(
      namedElsewhere(
        "async function get() { const url = 'https://a.example/'; await fetch(url); }",
      ),
    ).toEqual([]);
  });
});
