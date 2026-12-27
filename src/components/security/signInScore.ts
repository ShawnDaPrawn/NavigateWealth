/**
 * What the sign-in and security page works out from the account's settings:
 * how long ago the password last changed, and the score.
 */

export function formatLastChanged(date: string | null): string {
  if (!date) return 'Never';
  const d = new Date(date);
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays} days ago`;
  const [count, unit] =
    diffDays < 365 ? [Math.floor(diffDays / 30), 'month'] : [Math.floor(diffDays / 365), 'year'];
  return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
}

// ── Security Score ────────────────────────────────────────────────────────────

export function computeSecurityScore(
  twoFactorEnabled: boolean,
  passwordLastChanged: string | null,
): number {
  let score = 40; // base score for having an account with a password
  if (twoFactorEnabled) score += 35;
  if (passwordLastChanged) {
    const daysSinceChange = Math.floor(
      (Date.now() - new Date(passwordLastChanged).getTime()) / (1000 * 60 * 60 * 24),
    );
    if (daysSinceChange < 90) score += 25;
    else if (daysSinceChange < 180) score += 15;
    else score += 5;
  }
  return Math.min(score, 100);
}

export function getScoreConfig(score: number) {
  if (score >= 80) return { label: 'Well protected', tone: 'ok' };
  if (score >= 60) return { label: 'Good', tone: 'warn' };
  return { label: 'Could be stronger', tone: 'bad' };
}
