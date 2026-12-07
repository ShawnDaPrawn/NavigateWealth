/**
 * What to do next about an issue, as the issue page lists it.
 *
 * Only the screen asks this. It is a file of its own, and not part of
 * `qualityIssues.ts`, because the Edge Function imports that module and a
 * deploy uploads every module the function imports, whole: screen-only code
 * left there is paid for in a payload that is at its size limit
 * (`scripts/build/strip-edge-function.mjs`). Nothing under
 * `src/supabase/functions` should import this file.
 */
import { isQualityIssuePastResponseSla, type QualityIssue } from './qualityIssues.ts';

export function recommendQualityIssueActions(issue: QualityIssue): string[] {
  const actions: string[] = [];

  if (issue.reopenedAt) {
    actions.push(
      'Treat this as a regression because the same fingerprint appeared again after being resolved.',
    );
  }

  if (isQualityIssuePastResponseSla(issue)) {
    actions.push(
      'Escalate ownership because this issue is past the response target for its priority.',
    );
  }

  if (issue.category === 'security') {
    if (issue.fixAvailable) {
      actions.push(
        `Create a remediation task to upgrade ${issue.packageName || 'the affected dependency'}${issue.fixVersion ? ` to ${issue.fixVersion}` : ''}.`,
      );
    } else {
      actions.push(
        'Record the compensating control and monitor the advisory feed until a fix is published.',
      );
    }

    actions.push(
      'Confirm the vulnerable package is reachable in production paths and capture any immediate exposure.',
    );
    actions.push(
      'Retest with a fresh audit snapshot after the dependency change or mitigation lands.',
    );
  } else if (issue.category === 'runtime') {
    actions.push(
      'Reproduce the failure path with the affected screen or request flow open in the browser or logs.',
    );
    actions.push(
      'Capture the stack, user path, and environment so repeated reports collapse into one fix thread.',
    );
    actions.push('Patch the failing path, then verify the same runtime signal stops reappearing.');
  } else if (issue.category === 'configuration') {
    actions.push(
      'Check the relevant environment variables, secrets, and deploy-time configuration first.',
    );
    actions.push('Verify the failing config path in the current environment before changing code.');
  } else if (issue.category === 'accessibility') {
    actions.push(
      'Fix the affected control or page structure and retest with the same accessibility rule or scanner.',
    );
    actions.push(
      'Verify the user-visible interaction still behaves correctly after the markup change.',
    );
  } else if (issue.category === 'test') {
    actions.push(
      'Stabilize the failing test or its fixture, then rerun the focused suite before the full pass.',
    );
    actions.push(
      'Check whether the failure reflects a product regression or only a brittle assertion.',
    );
  } else {
    actions.push('Reproduce the issue on the latest code path before changing anything broad.');
    actions.push(
      'Land the smallest correction that removes the signal and verify with the originating feed.',
    );
  }

  if (issue.status === 'open' && !issue.ownerName) {
    actions.unshift('Assign an owner so the issue has a clear response path.');
  }

  if (!issue.linkedTaskId) {
    actions.push('Create a linked task if this issue will take more than a quick fix to close.');
  }

  if (issue.status === 'resolved' && !issue.resolutionEvidence) {
    actions.push('Add resolution evidence so the closure can be audited later.');
  }

  return actions;
}
