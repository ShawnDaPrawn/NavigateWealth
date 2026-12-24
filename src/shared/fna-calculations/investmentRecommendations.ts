/** Explanations of the calculated contribution choices, in today's rands. */
import type {
  INAAffordability,
  INAGoalResult,
  INARecommendation,
  INARecommendationType,
} from './investment.ts';

export function buildRecommendations(
  goalResults: INAGoalResult[],
  affordability: INAAffordability,
): INARecommendation[] {
  const recommendations: INARecommendation[] = [];

  if (!affordability.isAffordable && affordability.affordableMonthly !== null) {
    recommendations.push({
      goalId: 'portfolio',
      goalName: 'All goals',
      action: `${affordability.warningMessage} Fund the goals in priority order and revisit target dates or amounts for the rest.`,
      priority: 'high',
      impact: 'Keeps the savings plan sustainable for the client.',
      type: 'affordability',
    });
  }

  for (const goal of goalResults) {
    const rc = goal.requiredContributions;
    const priority = goal.priorityLevel ?? 'medium';

    if (goal.fundingGap.hasShortfall || rc.canMeetGoalReason) {
      let action: string;
      let type: INARecommendationType = 'funding';
      if (rc.canMeetGoalReason === 'horizon') {
        type = 'timeline';
        action =
          'The target date has passed or falls this month. Set a new target date, or fund the ' +
          `shortfall of R${formatRands(goal.fundingGap.gapAmount)} as a lump sum.`;
      } else if (rc.canMeetGoalReason === 'affordability') {
        type = 'affordability';
        const monthly = formatRands(rc.alternativeMonthlyContribution ?? 0);
        action =
          `The budget allows R${monthly} a month for this goal. ` +
          (rc.alternativeLumpSumToday > 0
            ? `At that monthly amount, consider a lump sum of R${formatRands(rc.alternativeLumpSumToday)} today, a later target date or a smaller goal.`
            : 'This allocation still meets the goal.');
      } else {
        action = `Increase monthly contribution by R${formatRands(rc.requiredAdditionalMonthly)} to meet this goal, or invest a lump sum of R${formatRands(rc.alternativeLumpSumToday)} today.`;
      }
      recommendations.push({
        goalId: goal.goalId,
        goalName: goal.goalName,
        action,
        priority,
        impact:
          type === 'affordability'
            ? 'Keeps the goal within the available monthly budget.'
            : goal.fundingGap.hasShortfall
              ? `This will help close the R${formatRands(goal.fundingGap.gapAmount)} funding gap`
              : 'Keeps the goal on track within the client’s budget',
        type,
      });
    }

    if (goal.suitabilityWarning) {
      recommendations.push({
        goalId: goal.goalId,
        goalName: goal.goalName,
        action: goal.suitabilityWarning,
        priority,
        impact: 'Reduces the risk of a market fall shortly before the money is needed.',
        type: 'suitability',
      });
    }
  }

  return recommendations;
}

/**
 * A whole-rand amount with comma thousands, without the "R" (callers add it):
 * 2000000 → "2,000,000". Formatted by hand because en-ZA gives spaces in Deno.
 */
export function formatRands(amount: number): string {
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
