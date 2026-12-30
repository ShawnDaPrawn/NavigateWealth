// @vitest-environment node
/**
 * A browser can refuse to copy: a policy of the office's computer, a page that
 * has lost the focus, a frame. A button that writes to the clipboard itself has
 * to expect that, or it says "Copied" over an empty clipboard, or says nothing.
 * `copyAndSay` (src/components/shared/copyAndSay.ts) does it for a screen.
 */
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { everywhere, lineOf, parse, visit } from '@/test/screen-source';

/** `….then(copied, refused)` or `….then(copied).catch(refused)`, further up the same chain. */
function answersRefusal(call: ts.Node): boolean {
  const access = call.parent;
  if (!ts.isPropertyAccessExpression(access) || !ts.isCallExpression(access.parent)) return false;
  if (access.name.text === 'catch') return true;
  if (access.name.text === 'then' && access.parent.arguments.length > 1) return true;
  return answersRefusal(access.parent);
}

function insideTry(node: ts.Node): boolean {
  for (let part = node; part.parent; part = part.parent) {
    if (ts.isTryStatement(part.parent) && part.parent.tryBlock === part) return true;
    if (ts.isFunctionLike(part.parent)) return false;
  }
  return false;
}

function unanswered(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    if (!ts.isCallExpression(node)) return;
    if (!/^navigator\s*\.clipboard\s*\??\.write(Text)?$/.test(node.expression.getText())) return;
    const awaited = ts.isAwaitExpression(node.parent) || ts.isReturnStatement(node.parent);
    if (answersRefusal(node) || (awaited && insideTry(node))) return;
    found.push(`${lineOf(node)} ${node.getText().replace(/\s+/g, ' ')}`);
  });
  return found;
}

describe('a button that copies', () => {
  it('is read rightly', () => {
    expect(unanswered('() => { navigator.clipboard.writeText(a); say("Copied"); }')).toHaveLength(
      1,
    );
    expect(unanswered('async () => { await navigator.clipboard.writeText(a); }')).toHaveLength(1);
    expect(unanswered('() => navigator.clipboard.writeText(a).then(tick)')).toHaveLength(1);
    expect(
      unanswered('() => { try { navigator.clipboard.writeText(a); } catch { no(); } }'),
    ).toHaveLength(1);
    expect(unanswered('() => navigator.clipboard?.writeText(a).then(tick).catch(no)')).toEqual([]);
    expect(unanswered('() => navigator.clipboard.writeText(a).then(tick, no)')).toEqual([]);
    expect(
      unanswered('async () => { try { await navigator.clipboard.writeText(a); } catch { no(); } }'),
    ).toEqual([]);
  });

  it('says so when the browser refuses', () => {
    expect(everywhere(unanswered)).toEqual([]);
  }, 60_000);
});
