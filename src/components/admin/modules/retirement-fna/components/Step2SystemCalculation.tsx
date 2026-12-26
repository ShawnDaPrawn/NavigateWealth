/**
 * Step 2: System Auto-Calculation
 *
 * Behaviour Rules:
 * - NO MANUAL EDITING IN THIS STEP
 * - Display all calculated values from Step 1 input
 * - Show formulas and assumptions used
 * - Display warnings and recommendations
 * - Navigation: Back to Step 1, Next to Step 3
 */

import { Card, CardContent, CardHeader, CardTitle } from '../../../../ui/card';
import { Alert, AlertDescription, AlertTitle } from '../../../../ui/alert';
import { CheckCircle2, AlertTriangle, Info, TrendingUp, TrendingDown } from 'lucide-react';
import { formatCurrency } from '../../../../../utils/currencyFormatter';
import { RetirementFNAInputs, RetirementCalculationResults } from '../types';
import { SVGBarChart } from '../../../../ui/svg-charts';
import { FNAStepNavigation } from '../../fna';
import { RetirementAnalysisDetails } from './RetirementAnalysisDetails';

interface Step2SystemCalculationProps {
  inputs: Partial<RetirementFNAInputs>;
  calculations: RetirementCalculationResults;
  onNext: () => void;
  onBack: () => void;
}

export function Step2SystemCalculation({
  inputs,
  calculations,
  onNext,
  onBack,
}: Step2SystemCalculationProps) {
  const {
    requiredCapital,
    projectedCapital,
    capitalShortfall,
    hasShortfall,
    requiredAdditionalContribution,
    shortfallPercentage,
    targetMonthlyIncome,
    yearsInRetirement,
  } = calculations;

  // The original retirement age stays in Step 1 when an adviser models a
  // different age. The projection's horizon reflects the effective choice.
  const retirementAge =
    inputs.currentAge === undefined
      ? inputs.retirementAge
      : Number(inputs.currentAge) + calculations.yearsToRetirement;

  const chartData = [
    {
      name: 'At Retirement',
      Projected: Math.round(projectedCapital),
      Required: Math.round(requiredCapital),
    },
  ];

  return (
    <div className="space-y-8">
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="text-sm">
          These figures use the current planning assumptions. You can review or change them in Step
          3.
        </AlertDescription>
      </Alert>

      {/* Status Banner */}
      <Alert
        className={hasShortfall ? 'border-yellow-200 bg-yellow-50' : 'border-green-200 bg-green-50'}
      >
        {hasShortfall ? (
          <AlertTriangle className="h-5 w-5 text-yellow-600" />
        ) : (
          <CheckCircle2 className="h-5 w-5 text-green-600" />
        )}
        <div>
          <AlertTitle className={hasShortfall ? 'text-yellow-900' : 'text-green-900'}>
            {hasShortfall ? 'Projected Shortfall Detected' : 'On Track for Retirement'}
          </AlertTitle>
          <AlertDescription className={hasShortfall ? 'text-yellow-800' : 'text-green-800'}>
            {hasShortfall
              ? `The client is currently projected to fall ${shortfallPercentage.toFixed(0)}% short of their required retirement capital.`
              : 'The client is projected to fully meet their retirement capital goals with current savings and contributions.'}
          </AlertDescription>
        </div>
      </Alert>

      {/* Key Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Target Monthly Income
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(targetMonthlyIncome)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Future rands, at retirement
              {calculations.targetMonthlyIncomeToday !== undefined &&
                ` · ${formatCurrency(calculations.targetMonthlyIncomeToday)} today`}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Required Capital
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(requiredCapital)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              To sustain income for {yearsInRetirement} years
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Projected Capital
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrency(projectedCapital)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              From current assets + contributions
            </p>
          </CardContent>
        </Card>

        <Card
          className={
            hasShortfall ? 'border-yellow-200 bg-yellow-50' : 'border-green-200 bg-green-50'
          }
        >
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {hasShortfall ? 'Shortfall' : 'Surplus'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className={`text-2xl font-bold flex items-center gap-1 ${hasShortfall ? 'text-yellow-700' : 'text-green-700'}`}
            >
              {hasShortfall ? (
                <TrendingDown className="h-5 w-5" />
              ) : (
                <TrendingUp className="h-5 w-5" />
              )}
              {formatCurrency(Math.abs(capitalShortfall))}
            </div>
            <p className="text-xs text-muted-foreground mt-1">At age {retirementAge}</p>
          </CardContent>
        </Card>
      </div>

      {/* Analysis and Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* System Analysis */}
        <Card>
          <CardHeader>
            <CardTitle>System Analysis</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3 text-sm">
              <p>
                Based on a retirement age of <strong>{retirementAge}</strong>, the client requires{' '}
                <strong>{formatCurrency(requiredCapital)}</strong> to maintain a living standard of{' '}
                <strong>{formatCurrency(targetMonthlyIncome)}</strong> per month
                {calculations.targetMonthlyIncomeToday !== undefined && (
                  <>
                    {' '}
                    (<strong>{formatCurrency(calculations.targetMonthlyIncomeToday)}</strong> in
                    today's money)
                  </>
                )}
                .
              </p>
              <p>
                Current savings and contribution levels are projected to reach{' '}
                <strong>{formatCurrency(projectedCapital)}</strong> by retirement.
              </p>
            </div>

            {hasShortfall && (
              <Alert className="border-primary/20 bg-primary/10">
                <Info className="h-4 w-4 text-primary" />
                <div>
                  <AlertTitle className="text-sm font-semibold">Recommendation</AlertTitle>
                  <AlertDescription className="text-sm mt-1">
                    To close this gap, an additional monthly contribution of{' '}
                    <strong>{formatCurrency(requiredAdditionalContribution)}</strong> is required.
                  </AlertDescription>
                </div>
              </Alert>
            )}
          </CardContent>
        </Card>

        {/* Capital Projection Chart */}
        <Card>
          <CardHeader>
            <CardTitle>Capital Projection</CardTitle>
          </CardHeader>
          <CardContent className="h-[280px]">
            <SVGBarChart
              data={chartData}
              categoryKey="name"
              series={[
                { key: 'Projected', label: 'Projected Capital', color: 'var(--primary, #6d28d9)' },
                { key: 'Required', label: 'Required Capital', color: '#9aa3b2' },
              ]}
              height={250}
              yAxisFormatter={(value) => `R${(value / 1000000).toFixed(1)}m`}
              tooltipFormatter={(value) => formatCurrency(value)}
              margin={{ top: 20, right: 30, left: 80, bottom: 20 }}
            />
          </CardContent>
        </Card>
      </div>

      <RetirementAnalysisDetails results={calculations} />

      <FNAStepNavigation step={2} onBack={onBack} onNext={onNext} />
    </div>
  );
}
