import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../../../ui/card';
import { Button } from '../../../../ui/button';
import { Label } from '../../../../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import { SegmentedList, SegmentedTrigger } from '../../../layout/page';
import { TaxPlanningInputs } from '../types';
import { ArrowRight, Info, User, Wallet, Calculator, HeartPulse } from 'lucide-react';
import { Switch } from '../../../../ui/switch';
import { toast } from 'sonner';
import { CurrencyInputField } from '../../../../ui/currency-input';
import { NumberInputField } from '../../../../ui/number-input';
import { useFormPrefill } from '../../form-prefill';
import { FNAStepNavigation } from '../../fna';
import { TAX_YEAR } from '../../../../../shared/tax/taxYear';
import { formatCurrencyWhole } from '../../../../../utils/currencyFormatter';

interface Step1Props {
  clientId?: string;
  initialData: Partial<TaxPlanningInputs>;
  onNext: (inputs: TaxPlanningInputs) => void;
  intakeMode?: boolean;
  submitLabel?: string;
  onSaveDraft?: (inputs: TaxPlanningInputs) => void;
}

export function Step1InputForm({
  clientId,
  initialData,
  onNext,
  intakeMode = false,
  submitLabel,
  onSaveDraft,
}: Step1Props) {
  const [activeTab, setActiveTab] = useState<string>('profile');
  const [prefillStarted, setPrefillStarted] = useState(false);

  const [formData, setFormData] = React.useState<TaxPlanningInputs>({
    age: 45,
    maritalStatus: 'married_out_community',
    taxResidency: 'resident',
    numberOfDependants: 2,
    employmentIncome: 0,
    variableIncome: 0,
    businessIncome: 0,
    rentalIncome: 0,
    interestIncome: 0,
    dividendIncome: 0,
    foreignIncome: 0,
    capitalGainsRealised: 0,
    raContributions: 0,
    tfsaContributionsLifetime: 0,
    medicalSchemeMembers: 3,
    employerFundContributions: 0,
    rentalExpenses: 0,
    businessExpenses: 0,
    tfsaContributionsThisYear: 0,
    medicalSchemeContributions: 0,
    outOfPocketMedicalExpenses: 0,
    hasDisability: false,
    ...initialData,
  });

  const { PrefillUI, startPrefill } = useFormPrefill({
    clientId,
    formId: 'tax-fna-step1',
    currentValues: formData as unknown as Record<string, unknown>,
    autoOpenReview: !intakeMode,
    onApplyValues: (values) => {
      setFormData((prev) => ({ ...prev, ...(values as Partial<TaxPlanningInputs>) }));
    },
  });

  useEffect(() => {
    const isInitialDataEmpty = Object.keys(initialData).length === 0;
    if (clientId && !prefillStarted && isInitialDataEmpty) {
      setPrefillStarted(true);
      void startPrefill();
    }
  }, [clientId, prefillStarted, initialData, startPrefill]);

  const handleChange = (field: keyof TaxPlanningInputs, value: string | number | boolean) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = () => {
    // Basic Validation
    if (formData.age < 0 || formData.age > 120) {
      toast.error('Please enter a valid age');
      return;
    }
    if (formData.employmentIncome < 0) {
      toast.error('Income cannot be negative');
      return;
    }

    onNext(formData);
  };

  return (
    <div className="space-y-6">
      {!intakeMode && PrefillUI}

      {/* Introduction / Context */}
      <div className="bg-blue-50 border border-blue-100 rounded-lg p-4 flex gap-3 items-start text-blue-800">
        <Info className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <h4 className="font-semibold text-sm">
            {intakeMode ? 'Your tax information' : 'Information Gathering'}
          </h4>
          <p className="text-sm mt-1 text-blue-700">
            {intakeMode
              ? 'Share your profile and annual income figures. Your adviser will apply tax rules and calculations after review.'
              : "Confirm the client's profile and annual gross income streams below. Do not apply any tax tables or calculations yet—enter raw gross figures."}
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <SegmentedList aria-label="Information sections">
          <SegmentedTrigger value="profile">Client profile</SegmentedTrigger>
          <SegmentedTrigger value="financial">Financial data</SegmentedTrigger>
        </SegmentedList>

        <TabsContent value="profile" className="space-y-6 mt-6">
          <Card>
            <CardHeader className="pb-3 border-b">
              <CardTitle className="text-lg flex items-center gap-2">
                <User className="h-5 w-5" />
                Client Profile
              </CardTitle>
              <CardDescription>
                Demographic factors affecting tax rebates and thresholds
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6">
              <div className="space-y-2">
                <Label>Age on {TAX_YEAR.endsOn}</Label>
                <NumberInputField
                  value={formData.age}
                  onValueChange={(v) => handleChange('age', v ?? 0)}
                />
                <p className="text-xs text-muted-foreground">
                  Age on the last day of the tax year — this sets the rebates and interest exemption
                </p>
              </div>

              <div className="space-y-2">
                <Label>Tax Residency</Label>
                <Select
                  value={formData.taxResidency}
                  onValueChange={(val: string) => handleChange('taxResidency', val)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="resident">SA Resident</SelectItem>
                    <SelectItem value="non_resident">Non-Resident</SelectItem>
                    <SelectItem value="dual">Dual Residency</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Marital Status</Label>
                <Select
                  value={formData.maritalStatus}
                  onValueChange={(val: string) => handleChange('maritalStatus', val)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">Single / Widowed / Divorced</SelectItem>
                    <SelectItem value="married_in_community">Married (In Community)</SelectItem>
                    <SelectItem value="married_out_community">
                      Married (Out of Community)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Medical Scheme Members</Label>
                <NumberInputField
                  value={formData.medicalSchemeMembers}
                  onValueChange={(v) => handleChange('medicalSchemeMembers', v ?? 0)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="financial" className="space-y-6 mt-6">
          {/* SECTION B: TAXABLE INCOME STREAMS */}
          <Card>
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <Wallet className="h-5 w-5" />
                Taxable Income Streams
              </CardTitle>
              <CardDescription>
                Enter annual gross amounts (Code 3601, 3606, etc.). Rental and business income are
                gross — enter their allowable expenses separately.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label>Employment Income</Label>
                  <CurrencyInputField
                    value={formData.employmentIncome}
                    onValueChange={(v) => handleChange('employmentIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Variable (Bonus/Comm)</Label>
                  <CurrencyInputField
                    value={formData.variableIncome}
                    onValueChange={(v) => handleChange('variableIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Business / Director Fees (Gross)</Label>
                  <CurrencyInputField
                    value={formData.businessIncome}
                    onValueChange={(v) => handleChange('businessIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Business Expenses (Allowable)</Label>
                  <CurrencyInputField
                    value={formData.businessExpenses ?? 0}
                    onValueChange={(v) => handleChange('businessExpenses', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Rental Income (Gross)</Label>
                  <CurrencyInputField
                    value={formData.rentalIncome}
                    onValueChange={(v) => handleChange('rentalIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Rental Expenses (Allowable)</Label>
                  <CurrencyInputField
                    value={formData.rentalExpenses ?? 0}
                    onValueChange={(v) => handleChange('rentalExpenses', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Bond interest, rates, levies, insurance, repairs, agent fees
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Foreign Income</Label>
                  <CurrencyInputField
                    value={formData.foreignIncome}
                    onValueChange={(v) => handleChange('foreignIncome', v ?? 0)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SECTION C: PASSIVE & CAPITAL */}
          <Card>
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <Calculator className="h-5 w-5" />
                Passive & Capital
              </CardTitle>
              <CardDescription>Investment returns and capital events</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label>Interest Income (Local)</Label>
                  <CurrencyInputField
                    value={formData.interestIncome}
                    onValueChange={(v) => handleChange('interestIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Dividend Income</Label>
                  <CurrencyInputField
                    value={formData.dividendIncome}
                    onValueChange={(v) => handleChange('dividendIncome', v ?? 0)}
                  />
                </div>

                <div className="space-y-2">
                  <Label>Capital Gains (Realised)</Label>
                  <CurrencyInputField
                    value={formData.capitalGainsRealised}
                    onValueChange={(v) => handleChange('capitalGainsRealised', v ?? 0)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SECTION D: CONTRIBUTIONS */}
          <Card>
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <ArrowRight className="h-5 w-5" />
                Deductions & Allowances
              </CardTitle>
              <CardDescription>Current contributions for the tax year</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label>Retirement Annuity Contributions (Annual)</Label>
                  <CurrencyInputField
                    value={formData.raContributions}
                    onValueChange={(v) => handleChange('raContributions', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">The client's own RA contributions</p>
                </div>

                <div className="space-y-2">
                  <Label>Pension / Provident Fund Contributions (Annual)</Label>
                  <CurrencyInputField
                    value={formData.employerFundContributions ?? 0}
                    onValueChange={(v) => handleChange('employerFundContributions', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Employee and employer contributions (incl. the employer fringe benefit). They
                    share the same {formatCurrencyWhole(TAX_YEAR.retirementFundDeduction.annualCap)}{' '}
                    / {TAX_YEAR.retirementFundDeduction.rate * 100}% limit as RAs.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>TFSA Lifetime Total</Label>
                  <CurrencyInputField
                    value={formData.tfsaContributionsLifetime}
                    onValueChange={(v) => handleChange('tfsaContributionsLifetime', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Cumulative contributions since inception (Max R500k)
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>TFSA Contributions This Tax Year</Label>
                  <CurrencyInputField
                    value={formData.tfsaContributionsThisYear ?? 0}
                    onValueChange={(v) => handleChange('tfsaContributionsThisYear', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Annual limit {formatCurrencyWhole(TAX_YEAR.taxFreeSavings.annualLimit)}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* SECTION E: MEDICAL EXPENSES (s6B) */}
          <Card>
            <CardHeader className="pb-3 border-b bg-muted/20">
              <CardTitle className="text-lg flex items-center gap-2">
                <HeartPulse className="h-5 w-5" />
                Medical Expenses (Optional)
              </CardTitle>
              <CardDescription>
                For the Section 6B additional medical expenses tax credit
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <Label>Medical Scheme Contributions Paid (Annual)</Label>
                  <CurrencyInputField
                    value={formData.medicalSchemeContributions ?? 0}
                    onValueChange={(v) => handleChange('medicalSchemeContributions', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    The portion the client pays, not the employer
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Out-of-Pocket Medical Expenses (Annual)</Label>
                  <CurrencyInputField
                    value={formData.outOfPocketMedicalExpenses ?? 0}
                    onValueChange={(v) => handleChange('outOfPocketMedicalExpenses', v ?? 0)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Qualifying expenses not recovered from the scheme
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-lg border p-4 md:col-span-2">
                  <div className="space-y-0.5">
                    <Label htmlFor="tax-has-disability">Disability in the family</Label>
                    <p className="text-xs text-muted-foreground">
                      The client, spouse or a child has a disability (s6B 33.3% rate)
                    </p>
                  </div>
                  <Switch
                    id="tax-has-disability"
                    checked={formData.hasDisability ?? false}
                    onCheckedChange={(v) => handleChange('hasDisability', v)}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <FNAStepNavigation
        step={1}
        onNext={handleSubmit}
        nextLabel={submitLabel ?? (intakeMode ? 'Continue to submit' : undefined)}
        secondaryActions={
          intakeMode && onSaveDraft ? (
            <Button type="button" variant="outline" onClick={() => onSaveDraft(formData)}>
              Save progress
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}
