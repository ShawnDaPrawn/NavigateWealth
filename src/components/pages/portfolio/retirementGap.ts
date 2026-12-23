/** Compare a published forecast only with the corresponding target. */
export function retirementGap(progress: number | null | undefined) {
  if (progress == null || !Number.isFinite(progress) || progress < 0 || progress >= 100)
    return null;
  const severity: 'high' | 'medium' = progress < 30 ? 'high' : 'medium';
  return {
    title: 'Retirement projection below target',
    description:
      'The analysis projects ' +
      progress +
      '% of the retirement goal. Review the shortfall with your adviser.',
    severity,
  };
}
