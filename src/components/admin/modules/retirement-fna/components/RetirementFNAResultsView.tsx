/**
 * Retirement FNA Results View Component
 * Displays detailed retirement analysis results for advisers (Read-Only View)
 * Matches the visual layout of Step 4 (Finalise) for consistency.
 */

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../../../ui/card';
import { Badge } from '../../../../ui/badge';
import { Separator } from '../../../../ui/separator';
import { Alert, AlertDescription } from '../../../../ui/alert';
import { CheckCircle2, AlertTriangle, TrendingUp, TrendingDown, Info } from 'lucide-react';
import { formatCurrency } from '../../../../../utils/currencyFormatter';
import type { RetirementFNAAdjustments, RetirementFNASession } from '../types';
import { RetirementAnalysisDetails } from './RetirementAnalysisDetails';
import { formatDay } from '../../../../../shared/formatting/format';

interface RetirementFNAResultsViewProps {
  fna: RetirementFNASession;
  onClose?: () => void;
}

export function RetirementFNAResultsView({ fna }: RetirementFNAResultsViewProps) {
  if (!fna.results) {
    return (
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          No results available. Please calculate the analysis first.
        </AlertDescription>
      </Alert>
    );
  }

  const { results, inputs } = fna;
  // Publishing saves the adviser's changes and notes merged into the inputs.
  const adjustments: RetirementFNAAdjustments = { ...inputs, ...fna.adjustments };

  const {
    targetMonthlyIncome,
    requiredCapital,
    projectedCapital,
    capitalShortfall,
    hasShortfall,
    requiredAdditionalContribution,
    totalRecommendedContribution,
    yearsInRetirement,
  } = results;

  const effectiveRetirementAge = adjustments.retirementAge || inputs.retirementAge;
  const effectiveYearsInRetirement = adjustments.yearsInRetirement || yearsInRetirement;

  return (
    <div className="space-y-8">
      {/* Status Alert */}
      <Alert
        className={hasShortfall ? 'border-yellow-200 bg-yellow-50' : 'border-green-200 bg-green-50'}
      >
        {hasShortfall ? (
          <AlertTriangle className="h-5 w-5 text-yellow-600" />
        ) : (
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        )}
        <div>
          <AlertDescription
            className={
              hasShortfall ? 'text-yellow-900 font-semibold' : 'text-green-900 font-semibold'
            }
          >
            {hasShortfall
              ? 'Retirement Shortfall Identified - Action Required'
              : 'Client is On Track to Meet Retirement Goals'}
          </AlertDescription>
          <div className="text-xs mt-1 opacity-80 pl-6">
            Published on {formatDay(fna.updatedAt)} • Version {fna.version}
          </div>
        </div>
      </Alert>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Summary Card */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle>Retirement Plan Summary</CardTitle>
                <CardDescription className="mt-2">
                  Final calculated values based on published analysis
                </CardDescription>
              </div>
              <Badge
                variant={hasShortfall ? 'destructive' : 'default'}
                className={
                  hasShortfall
                    ? 'bg-yellow-100 text-yellow-800 hover:bg-yellow-100'
                    : 'bg-green-100 text-green-800 hover:bg-green-100'
                }
              >
                {hasShortfall ? 'Shortfall' : 'On Track'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Key Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-muted/50 p-4 rounded-lg">
                <p className="text-sm text-muted-foreground mb-1">Target Monthly Income</p>
                <p className="text-2xl font-bold">{formatCurrency(targetMonthlyIncome)}</p>
                <p className="text-xs text-muted-foreground">
                  Future rands, at retirement
                  {results.targetMonthlyIncomeToday !== undefined &&
                    ` · ${formatCurrency(results.targetMonthlyIncomeToday)} in today's money`}
                </p>
              </div>
              <div className="bg-muted/50 p-4 rounded-lg">
                <p className="text-sm text-muted-foreground mb-1">Required Capital</p>
                <p className="text-2xl font-bold">{formatCurrency(requiredCapital)}</p>
                <p className="text-xs text-muted-foreground">At age {effectiveRetirementAge}</p>
              </div>
              <div className="bg-muted/50 p-4 rounded-lg">
                <p className="text-sm text-muted-foreground mb-1">Projected Capital</p>
                <p className="text-2xl font-bold">{formatCurrency(projectedCapital)}</p>
                <p className="text-xs text-muted-foreground">
                  From current savings + contributions
                </p>
              </div>
              <div
                className={`p-4 rounded-lg ${hasShortfall ? 'bg-yellow-50 border border-yellow-200' : 'bg-green-50 border border-green-200'}`}
              >
                <p className="text-sm text-muted-foreground mb-1">
                  {hasShortfall ? 'Capital Shortfall' : 'Capital Surplus'}
                </p>
                <p
                  className={`text-2xl font-bold flex items-center gap-1 ${hasShortfall ? 'text-yellow-700' : 'text-green-700'}`}
                >
                  {hasShortfall ? (
                    <TrendingDown className="h-5 w-5" />
                  ) : (
                    <TrendingUp className="h-5 w-5" />
                  )}
                  {formatCurrency(Math.abs(capitalShortfall))}
                </p>
                <p className="text-xs text-muted-foreground">Difference at retirement</p>
              </div>
            </div>

            <Separator />

            {/* Recommendation */}
            <div>
              <h4 className="font-semibold mb-3">Final Recommendation</h4>
              {hasShortfall ? (
                <Card className="border-yellow-200 bg-yellow-50/50">
                  <CardContent className="pt-6">
                    <div className="space-y-3">
                      <p className="text-sm">
                        Based on the analysis, the client requires an{' '}
                        <strong>additional monthly contribution</strong> to meet their retirement
                        goals:
                      </p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-primary">
                          {formatCurrency(requiredAdditionalContribution)}
                        </span>
                        <span className="text-muted-foreground">per month</span>
                      </div>
                      <Separator />
                      <div className="text-sm text-muted-foreground">
                        <div className="flex justify-between">
                          <span>Current Monthly Contribution:</span>
                          <span className="font-medium">
                            {formatCurrency(inputs.currentMonthlyContribution || 0)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Required Additional:</span>
                          <span className="font-medium">
                            {formatCurrency(requiredAdditionalContribution)}
                          </span>
                        </div>
                        <Separator className="my-2" />
                        <div className="flex justify-between text-base font-semibold text-foreground">
                          <span>Total Recommended:</span>
                          <span>{formatCurrency(totalRecommendedContribution)}</span>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card className="border-green-200 bg-green-50/50">
                  <CardContent className="pt-6">
                    <div className="flex gap-3">
                      <CheckCircle2 className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
                      <div className="space-y-2">
                        <p className="font-semibold text-green-900">Client's Plan is On Track</p>
                        <p className="text-sm text-green-800">
                          Current savings and contribution levels are projected to meet or exceed
                          the required retirement capital. The client is well-positioned to achieve
                          their retirement income goals.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>

            {/* Adviser Notes */}
            {adjustments.adviserNotes && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium">Adviser Notes</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                    {adjustments.adviserNotes}
                  </p>
                </CardContent>
              </Card>
            )}
          </CardContent>
        </Card>

        {/* Assumptions Sidebar */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Assumptions Used</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-muted-foreground">Client Profile</p>
              <div className="mt-2 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Current Age:</span>
                  <span className="font-medium">{inputs.currentAge}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Retirement Age:</span>
                  <span className="font-medium">{effectiveRetirementAge}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Years to Retirement:</span>
                  <span className="font-medium">{results.yearsToRetirement}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Years in Retirement:</span>
                  <span className="font-medium">{effectiveYearsInRetirement}</span>
                </div>
              </div>
            </div>

            <Separator />

            <div>
              <p className="text-muted-foreground">Economic Assumptions</p>
              <div className="mt-2 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Inflation (CPI):</span>
                  <span className="font-medium">
                    {((results.inflationRate ?? adjustments.inflationRate ?? 0.06) * 100).toFixed(
                      1,
                    )}
                    %
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pre-Ret Growth:</span>
                  <span className="font-medium">
                    {(
                      (results.preRetirementReturn ?? adjustments.preRetirementReturn ?? 0.1) * 100
                    ).toFixed(1)}
                    %
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Post-Ret Growth:</span>
                  <span className="font-medium">
                    {(
                      (results.postRetirementReturn ?? adjustments.postRetirementReturn ?? 0.08) *
                      100
                    ).toFixed(1)}
                    %
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Salary Escalation:</span>
                  <span className="font-medium">
                    {(results.realSalaryGrowth * 100).toFixed(1)}%
                  </span>
                </div>
                {results.premiumEscalation !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Contribution Escalation:</span>
                    <span className="font-medium">
                      {(results.premiumEscalation * 100).toFixed(1)}%
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Replacement Ratio:</span>
                  <span className="font-medium">
                    {(
                      (results.replacementRatio ?? adjustments.replacementRatio ?? 0.75) * 100
                    ).toFixed(0)}
                    %
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <RetirementAnalysisDetails results={results} />

      {/* Compliance Notice */}
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="text-sm">
          This analysis is based on standard actuarial assumptions and current legislation. Actual
          results may vary based on market conditions, legislative changes, and individual
          circumstances.
        </AlertDescription>
      </Alert>
    </div>
  );
}
