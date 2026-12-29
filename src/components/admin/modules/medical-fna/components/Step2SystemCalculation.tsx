/**
 * Step 2: System Auto-Calculation
 *
 * Behaviour Rules:
 * - NO MANUAL EDITING IN THIS STEP
 * - Display all calculated values from Step 1 input
 * - Show formulas and assumptions used
 * - Navigation: Back to Step 1, Next to Step 3
 */

import { Shield, Users, Wallet, Clock, Info, Umbrella, Scale } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../../../ui/card';
import { Alert, AlertDescription } from '../../../../ui/alert';
import { MedicalFNAInputs, MedicalFNAResults } from '../types';
import { FNAStepNavigation } from '../../fna';
import { formatCurrencyWhole } from '../../../../../utils/currencyFormatter';

interface Step2Props {
  inputs: Partial<MedicalFNAInputs>;
  calculations: MedicalFNAResults;
  onNext: () => void;
  onBack: () => void;
}

export function Step2SystemCalculation({ inputs, calculations, onNext, onBack }: Step2Props) {
  // The recommendation counts the client too, so the plan of today has to as well.
  const hasPlan = Boolean(inputs.existingPlanType || inputs.existingTotalPremium);
  const membersNow = hasPlan ? 1 + (inputs.existingDependents ?? 0) : undefined;

  return (
    <div className="space-y-8">
      <Alert>
        <Info className="h-4 w-4" />
        <AlertDescription className="text-sm">
          All calculations below are system-generated and cannot be edited in this step. You will
          have the opportunity to apply manual overrides in Step 3.
        </AlertDescription>
      </Alert>

      {/* In-Hospital Cover */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-semibold">In-Hospital Cover</CardTitle>
          </div>
          <CardDescription>Hospital benefit level recommendation</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inputs.existingHospitalCover && (
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Current Cover
                </p>
                <p className="text-lg font-medium">{inputs.existingHospitalCover}</p>
              </div>
            )}
            <div className="p-3 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                System Recommendation
              </p>
              <p className="text-lg font-bold text-primary">
                {calculations.recommendedInHospitalCover}
              </p>
            </div>
          </div>
          <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
            "{calculations.rationale.hospital}"
          </div>
        </CardContent>
      </Card>

      {/* Medical Savings Account */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-semibold">Medical Savings Account</CardTitle>
          </div>
          <CardDescription>MSA necessity assessment</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inputs.existingMSA !== undefined && (
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Current MSA
                </p>
                <p className="text-lg font-medium">{formatCurrencyWhole(inputs.existingMSA)}</p>
              </div>
            )}
            <div className="p-3 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                System Recommendation
              </p>
              <p className="text-lg font-bold text-primary">
                {calculations.msaRecommended ? 'Recommended' : 'Not Recommended'}
              </p>
            </div>
          </div>
          <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
            "{calculations.rationale.msa}"
          </div>
        </CardContent>
      </Card>

      {/* Members to cover */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-semibold">Members to Cover</CardTitle>
          </div>
          <CardDescription>The client and everybody on the same medical aid</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {membersNow !== undefined && (
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Members Now
                </p>
                <p className="text-lg font-medium">{membersNow}</p>
              </div>
            )}
            <div className="p-3 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                System Recommendation
              </p>
              <p className="text-lg font-bold text-primary">{calculations.recommendedDependents}</p>
            </div>
          </div>
          <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
            "{calculations.rationale.dependents}"
          </div>
        </CardContent>
      </Card>

      {/* Late Joiner Penalty */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-primary" />
            <CardTitle className="text-lg font-semibold">Late Joiner Penalty</CardTitle>
          </div>
          <CardDescription>Permanent premium increase assessment</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {inputs.existingLJP !== undefined && (
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Current Penalty
                </p>
                <p className="text-lg font-medium">{formatCurrencyWhole(inputs.existingLJP)}</p>
              </div>
            )}
            <div className="p-3 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                Applicable Penalty Band
              </p>
              <p
                className={`text-2xl font-bold ${calculations.ljpBand !== '0%' ? 'text-destructive' : 'text-primary'}`}
              >
                {calculations.ljpBand}
              </p>
              {calculations.ljpBand !== '0%' && (
                <p className="text-xs text-muted-foreground mt-1">
                  This is a permanent monthly premium increase
                </p>
              )}
              {calculations.ljpPenaltyYears !== undefined && (
                <p className="text-xs text-muted-foreground mt-1">
                  Penalty years: {calculations.ljpPenaltyYears}
                  {calculations.ljpMethod === 'regulation-13' && ' (Regulation 13 formula)'}
                  {calculations.ljpMethod === 'years-without-cover' &&
                    ' (years without cover — fallback)'}
                </p>
              )}
            </div>
          </div>
          <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
            "{calculations.rationale.ljp}"
          </div>
        </CardContent>
      </Card>

      {/* Gap Cover */}
      {calculations.gapCoverRecommended !== undefined && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Umbrella className="w-5 h-5 text-primary" />
              <CardTitle className="text-lg font-semibold">Gap Cover</CardTitle>
            </div>
            <CardDescription>In-hospital shortfall and co-payment protection</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-3 bg-muted/50 rounded-lg">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                System Recommendation
              </p>
              <p className="text-lg font-bold text-primary">
                {calculations.gapCoverRecommended ? 'Recommended' : 'Optional'}
              </p>
            </div>
            {calculations.rationale.gapCover && (
              <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
                "{calculations.rationale.gapCover}"
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Premium Affordability */}
      {calculations.premiumAffordability && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-primary" />
              <CardTitle className="text-lg font-semibold">Premium Affordability</CardTitle>
            </div>
            <CardDescription>Current premium against net monthly income</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Premium / Net Income
                </p>
                <p
                  className={`text-lg font-bold ${calculations.premiumAffordability.exceedsGuideline ? 'text-destructive' : 'text-primary'}`}
                >
                  {(calculations.premiumAffordability.premiumToIncomeRatio * 100).toFixed(1)}%
                </p>
              </div>
              <div className="p-3 bg-muted/30 rounded-lg border">
                <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider mb-1">
                  Monthly Premium
                </p>
                <p className="text-lg font-medium">
                  {formatCurrencyWhole(calculations.premiumAffordability.monthlyPremium)}
                </p>
              </div>
            </div>
            {calculations.rationale.affordability && (
              <div className="text-sm text-muted-foreground bg-muted/30 p-3 rounded border italic">
                "{calculations.rationale.affordability}"
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <FNAStepNavigation step={2} onBack={onBack} onNext={onNext} />
    </div>
  );
}
