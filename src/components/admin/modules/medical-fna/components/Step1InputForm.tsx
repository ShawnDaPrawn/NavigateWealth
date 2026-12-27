/**
 * Step 1: Information Gathering
 *
 * Behaviour Rules:
 * - Client keys arrive only through the shared review prefill (useFormPrefill),
 *   the same path every FNA uses, including Load from Policies
 * - Changes may be edited and persisted back to client profile
 * - All inputs validated before proceeding to Step 2
 */

import React from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Info,
  Users,
  Shield,
  Wallet,
  Clock,
  AlertCircle,
  Heart,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../ui/card';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { CurrencyInputField } from '../../../../ui/currency-input';
import { NumberInputField } from '../../../../ui/number-input';
import { Switch } from '../../../../ui/switch';
import { RadioGroup, RadioGroupItem } from '../../../../ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../../ui/form';
import { MedicalFNAInputSchema, MedicalFNAFormValues } from '../schema';
import { MedicalFNAInputs } from '../types';
import { useFormPrefill } from '../../form-prefill';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import { SegmentedList } from '../../../layout/page';
import { FNASectionTrigger, FNAStep1Problems, FNAStepNavigation } from '../../fna';

interface Step1Props {
  clientId?: string;
  initialData?: Partial<MedicalFNAInputs>;
  onNext: (data: MedicalFNAInputs) => void;
  intakeMode?: boolean;
  submitLabel?: string;
  onSaveDraft?: (data: MedicalFNAInputs) => void;
  /** Hands over a way to read the form as it stands, so that leaving it keeps
   * what was typed (the client's own intake). */
  trackDraft?: (read: () => MedicalFNAInputs) => void;
}

/** The five sections of Step 1 and the fields each holds (to mark problems). */
const MEDICAL_STEP1_TABS: ReadonlyArray<{
  value: string;
  label: string;
  fields: ReadonlyArray<keyof MedicalFNAFormValues>;
}> = [
  {
    value: 'household',
    label: 'Household',
    fields: ['spousePartner', 'childrenCount', 'adultDependantsCount'],
  },
  {
    value: 'health',
    label: 'Health & use',
    fields: [
      'chronicPmbCount',
      'specialistVisitFreq',
      'plannedProcedures24m',
      'providerChoicePreference',
    ],
  },
  {
    value: 'budget',
    label: 'Budget',
    fields: ['annualDayToDayEstimate', 'cashflowSensitivity', 'netMonthlyIncome'],
  },
  {
    value: 'existing',
    label: 'Existing cover',
    fields: [
      'existingPlanType',
      'existingHospitalCover',
      'existingTotalPremium',
      'existingMSA',
      'existingLJP',
      'existingDependents',
    ],
  },
  {
    value: 'ljp',
    label: 'Late joiner penalty',
    fields: [
      'currentAge',
      'creditableCoverageYearsAfter21',
      'coveredBeforeApril2001',
      'yearsWithoutCoverAfter35',
    ],
  },
];

export function Step1InputForm({
  clientId,
  initialData,
  onNext,
  intakeMode = false,
  submitLabel,
  onSaveDraft,
  trackDraft,
}: Step1Props) {
  const form = useForm<MedicalFNAFormValues>({
    // zodResolver infers its INPUT type from the schema, where every field with
    // a .default() is optional; MedicalFNAFormValues (z.infer = OUTPUT) has them
    // required. The form operates on the OUTPUT shape (defaults are always
    // present), so assert the resolver to that shape. Runtime behaviour is
    // unchanged — zod still applies the defaults.
    resolver: zodResolver(MedicalFNAInputSchema) as unknown as Resolver<MedicalFNAFormValues>,
    defaultValues: {
      spousePartner: initialData?.spousePartner ?? false,
      childrenCount: initialData?.childrenCount ?? 0,
      adultDependantsCount: initialData?.adultDependantsCount ?? 0,
      chronicPmbCount: initialData?.chronicPmbCount ?? 0,
      plannedProcedures24m: initialData?.plannedProcedures24m ?? false,
      specialistVisitFreq: initialData?.specialistVisitFreq ?? '0-1',
      providerChoicePreference: initialData?.providerChoicePreference ?? 'Network OK',
      annualDayToDayEstimate: initialData?.annualDayToDayEstimate ?? 0,
      cashflowSensitivity: initialData?.cashflowSensitivity ?? 'Medium',
      // Blank until it is known: a client of 58 taken for 30 has no late joiner penalty.
      currentAge: initialData?.currentAge,
      yearsWithoutCoverAfter35: initialData?.yearsWithoutCoverAfter35 ?? 0,
      creditableCoverageYearsAfter21: initialData?.creditableCoverageYearsAfter21,
      coveredBeforeApril2001: initialData?.coveredBeforeApril2001 ?? false,
      netMonthlyIncome: initialData?.netMonthlyIncome ?? 0,
      existingPlanType: initialData?.existingPlanType ?? '',
      existingHospitalCover: initialData?.existingHospitalCover ?? '',
      existingTotalPremium: initialData?.existingTotalPremium ?? 0,
      existingMSA: initialData?.existingMSA ?? 0,
      existingLJP: initialData?.existingLJP ?? 0,
      existingDependents: initialData?.existingDependents ?? 0,
    },
  });

  const [prefillStarted, setPrefillStarted] = React.useState(false);

  // The Regulation 13 inputs replace "years without cover" once captured.
  const creditableCoverage = form.watch('creditableCoverageYearsAfter21');
  const coveredBeforeApril2001 = form.watch('coveredBeforeApril2001');
  const usesRegulation13 =
    typeof creditableCoverage === 'number' && Number.isFinite(creditableCoverage);

  // Client keys reach this form only through the shared review prefill. The
  // review stays available throughout; only the automatic start is gated.
  const { PrefillUI, startPrefill, refreshFromPolicies, refreshing } = useFormPrefill({
    // Only staff may read the record this way; a client's own form was refused.
    clientId: intakeMode ? undefined : clientId,
    formId: 'medical-fna-step1',
    currentValues: form.getValues() as Record<string, unknown>,
    autoOpenReview: !intakeMode,
    onApplyValues: (values) => {
      Object.entries(values).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        const typedKey = key as keyof MedicalFNAFormValues;
        if (typedKey in form.getValues()) {
          form.setValue(typedKey, value as never);
        }
      });
    },
  });

  React.useEffect(() => {
    if (clientId && (!initialData || Object.keys(initialData).length === 0) && !prefillStarted) {
      setPrefillStarted(true);
      void startPrefill();
    }
  }, [clientId, initialData, prefillStarted, startPrefill]);

  const answers = () => form.getValues() as MedicalFNAInputs;
  // After every render, so the reader always sees what is in the form now.
  React.useEffect(() => trackDraft?.(answers));

  const onSubmit = (data: MedicalFNAFormValues) => {
    onNext(data);
  };

  const [activeTab, setActiveTab] = React.useState<string>('household');
  const errorCountFor = (tab: (typeof MEDICAL_STEP1_TABS)[number]) =>
    tab.fields.filter((name) => name in form.formState.errors).length;
  const tabsWithErrors = form.formState.isSubmitted
    ? MEDICAL_STEP1_TABS.filter((tab) => errorCountFor(tab) > 0)
    : [];

  // "Run calculation" checks every section, not only the one on screen: open
  // the first section with a problem so its field and message are in view.
  const onInvalid = (errors: Partial<Record<string, unknown>>) => {
    const first = MEDICAL_STEP1_TABS.find((tab) => tab.fields.some((name) => name in errors));
    if (first) setActiveTab(first.value);
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} className="space-y-6 pb-12">
        {!intakeMode && PrefillUI}

        <FNAStep1Problems
          problems={tabsWithErrors.map((tab) => {
            const count = errorCountFor(tab);
            return {
              section: tab.value,
              label: tab.label,
              detail: `${count} field${count === 1 ? '' : 's'}`,
            };
          })}
          onOpen={setActiveTab}
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <SegmentedList aria-label="Information sections">
            {MEDICAL_STEP1_TABS.map((tab) => (
              <FNASectionTrigger
                key={tab.value}
                value={tab.value}
                label={tab.label}
                hasProblem={tabsWithErrors.includes(tab)}
              />
            ))}
          </SegmentedList>

          <TabsContent value="household" className="mt-6">
            {/* Section A: Household */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-primary" />
                  <CardTitle className="text-lg">Household Composition</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <FormField
                  control={form.control}
                  name="spousePartner"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">Spouse / Partner</FormLabel>
                        <div className="text-xs text-muted-foreground">
                          Include spouse on policy?
                        </div>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="childrenCount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Children</FormLabel>
                      <FormControl>
                        <NumberInputField
                          name={field.name}
                          ref={field.ref}
                          value={field.value}
                          onBlur={field.onBlur}
                          onValueChange={(v) => field.onChange(v ?? 0)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="adultDependantsCount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Adult Dependants</FormLabel>
                      <FormControl>
                        <NumberInputField
                          name={field.name}
                          ref={field.ref}
                          value={field.value}
                          onBlur={field.onBlur}
                          onValueChange={(v) => field.onChange(v ?? 0)}
                        />
                      </FormControl>
                      <div className="text-xs text-muted-foreground">Parents, siblings, etc.</div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="health" className="mt-6">
            {/* Section B: Risk & Utilisation */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Shield className="w-5 h-5 text-primary" />
                  <CardTitle className="text-lg">Risk & Utilisation Profile</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="chronicPmbCount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Chronic PMB Conditions</FormLabel>
                        <div className="grid grid-cols-3 gap-2">
                          {[0, 1, 2].map((val) => (
                            <div
                              key={val}
                              onClick={() => field.onChange(val)}
                              className={`
                            cursor-pointer rounded-md border p-3 text-center transition-all hover:bg-muted/50
                            ${
                              field.value === val
                                ? 'border-primary bg-primary/10 text-primary font-medium'
                                : field.value >= 2 && val === 2
                                  ? 'border-primary bg-primary/10 text-primary font-medium'
                                  : 'border-input'
                            }`}
                            >
                              {val === 2 ? '2+' : val}
                            </div>
                          ))}
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          PMB conditions covered by law (e.g. Hypertension, Asthma)
                        </div>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="specialistVisitFreq"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Specialist Visits per Year</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select frequency" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="0-1">Low (0-1 / year)</SelectItem>
                            <SelectItem value="2-4">Moderate (2-4 / year)</SelectItem>
                            <SelectItem value="5+">High (5+ / year)</SelectItem>
                          </SelectContent>
                        </Select>
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="plannedProcedures24m"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">Planned Procedures</FormLabel>
                          <div className="text-xs text-muted-foreground">
                            Any surgery or scopes in next 24m?
                          </div>
                        </div>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="providerChoicePreference"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Provider Preference</FormLabel>
                        <RadioGroup
                          onValueChange={field.onChange}
                          defaultValue={field.value}
                          className="flex gap-4"
                        >
                          <FormItem className="flex items-center space-x-3 space-y-0">
                            <FormControl>
                              <RadioGroupItem value="Network OK" />
                            </FormControl>
                            <FormLabel className="font-normal">Network OK</FormLabel>
                          </FormItem>
                          <FormItem className="flex items-center space-x-3 space-y-0">
                            <FormControl>
                              <RadioGroupItem value="Any provider" />
                            </FormControl>
                            <FormLabel className="font-normal">Any Provider</FormLabel>
                          </FormItem>
                        </RadioGroup>
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="budget" className="mt-6">
            {/* Section C: Financial */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Wallet className="w-5 h-5 text-primary" />
                  <CardTitle className="text-lg">Day-to-Day & Financial</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="annualDayToDayEstimate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Est. Annual Day-to-Day Spend (R)</FormLabel>
                      <FormControl>
                        <CurrencyInputField
                          name={field.name}
                          ref={field.ref}
                          value={field.value}
                          onBlur={field.onBlur}
                          onValueChange={(v) => field.onChange(v ?? 0)}
                        />
                      </FormControl>
                      <div className="text-xs text-muted-foreground">
                        GP, Meds, Optometry, Dentistry, etc.
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="cashflowSensitivity"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Cashflow Sensitivity</FormLabel>
                      <div className="grid grid-cols-3 gap-2">
                        {['Low', 'Medium', 'High'].map((opt) => (
                          <div
                            key={opt}
                            onClick={() => field.onChange(opt)}
                            className={`
                           cursor-pointer rounded-md border p-3 text-center transition-all hover:bg-muted/50 text-sm
                           ${
                             field.value === opt
                               ? 'border-primary bg-primary/10 text-primary font-medium'
                               : 'border-input'
                           }`}
                          >
                            {opt}
                          </div>
                        ))}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        High = Prefers predictable monthly premiums over ad-hoc bills
                      </div>
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="netMonthlyIncome"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Net Monthly Income (R)</FormLabel>
                      <FormControl>
                        <CurrencyInputField
                          name={field.name}
                          ref={field.ref}
                          value={field.value}
                          onBlur={field.onBlur}
                          onValueChange={(v) => field.onChange(v ?? 0)}
                        />
                      </FormControl>
                      <div className="text-xs text-muted-foreground">
                        Optional — checks the premium against 10% of net income
                      </div>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="existing" className="mt-6">
            {/* Section E: Existing Medical Aid Details */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 flex-wrap gap-x-4 gap-y-2">
                <div className="flex items-center gap-2">
                  <Heart className="w-5 h-5 text-primary" />
                  <CardTitle className="text-lg">Existing Medical Aid Details (Optional)</CardTitle>
                </div>
                {clientId && !intakeMode && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void refreshFromPolicies()}
                    disabled={refreshing}
                    className="flex-shrink-0"
                  >
                    {refreshing ? (
                      <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3 mr-1.5" />
                    )}
                    Load from Policies
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="existingPlanType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Current Plan Type</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. Classic Saver" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="existingHospitalCover"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Current Hospital Tariff</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select tariff rate" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="100%">100% Scheme Rate</SelectItem>
                            <SelectItem value="200%">200% Scheme Rate</SelectItem>
                            <SelectItem value="Other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="existingTotalPremium"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Total Monthly Premium (R)</FormLabel>
                        <FormControl>
                          <CurrencyInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v ?? 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="existingMSA"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Medical Savings Account (MSA)</FormLabel>
                        <FormControl>
                          <CurrencyInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v ?? 0)}
                          />
                        </FormControl>
                        <div className="text-xs text-muted-foreground">
                          Monthly allocation or balance
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="existingLJP"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Current Late Joiner Penalty (R)</FormLabel>
                        <FormControl>
                          <CurrencyInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v ?? 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="existingDependents"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Number of Dependents</FormLabel>
                        <FormControl>
                          <NumberInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v ?? 0)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="ljp" className="mt-6">
            {/* Section D: Compliance / LJP */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-primary" />
                  <CardTitle className="text-lg">Late Joiner Penalty (LJP) Assessment</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                {/* Info Banner */}
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 flex gap-3">
                  <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                  <div className="text-sm space-y-1">
                    <p className="font-medium text-blue-900">What is Late Joiner Penalty?</p>
                    <p className="text-blue-800">
                      LJP is a <strong>permanent monthly premium increase</strong> for individuals
                      who join a medical aid after age 35 with gaps in prior South African medical
                      scheme coverage. It ranges from <strong>5% to 75%</strong>. Under Regulation
                      13, penalty years = age − (35 + years of creditable cover after age 21).
                      Continuous cover since before 1 April 2001 is exempt.
                    </p>
                  </div>
                </div>

                {/* Input Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <FormField
                    control={form.control}
                    name="currentAge"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Current Age</FormLabel>
                        <FormControl>
                          <NumberInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v)}
                          />
                        </FormControl>
                        <div className="text-xs text-muted-foreground">Client's current age</div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="creditableCoverageYearsAfter21"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Years of Creditable Cover After Age 21</FormLabel>
                        <FormControl>
                          <NumberInputField
                            name={field.name}
                            ref={field.ref}
                            value={field.value}
                            onBlur={field.onBlur}
                            onValueChange={(v) => field.onChange(v)}
                            disabled={coveredBeforeApril2001}
                          />
                        </FormControl>
                        <div className="text-xs text-muted-foreground">
                          Total years on any SA medical scheme since turning 21 (Regulation 13).
                          Leave blank to use years without cover instead.
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="coveredBeforeApril2001"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">
                            Covered Since Before April 2001
                          </FormLabel>
                          <div className="text-xs text-muted-foreground">
                            Continuous medical scheme cover since before 1 April 2001 (exempt)
                          </div>
                        </div>
                        <FormControl>
                          <Switch checked={field.value ?? false} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  {!usesRegulation13 && !coveredBeforeApril2001 && (
                    <FormField
                      control={form.control}
                      name="yearsWithoutCoverAfter35"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Years Without Medical Aid After Age 35 (Fallback)</FormLabel>
                          <FormControl>
                            <NumberInputField
                              name={field.name}
                              ref={field.ref}
                              value={field.value}
                              onBlur={field.onBlur}
                              onValueChange={(v) => field.onChange(v ?? 0)}
                            />
                          </FormControl>
                          <div className="text-xs text-muted-foreground">
                            Used only when creditable cover is not captured. It ignores cover held
                            between 21 and 35, so it can overstate the penalty.
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>

                {/* Penalty Bands Reference */}
                <div className="bg-muted/50 rounded-lg p-4 space-y-3">
                  <p className="text-sm font-medium text-foreground">Penalty Bands:</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
                    <div className="bg-background rounded border p-3">
                      <div className="font-semibold text-foreground">0 years</div>
                      <div className="text-muted-foreground">No penalty</div>
                    </div>
                    <div className="bg-background rounded border p-3">
                      <div className="font-semibold text-amber-600">1-4 years</div>
                      <div className="text-muted-foreground">+5% premium</div>
                    </div>
                    <div className="bg-background rounded border p-3">
                      <div className="font-semibold text-orange-600">5-14 years</div>
                      <div className="text-muted-foreground">+25% premium</div>
                    </div>
                    <div className="bg-background rounded border p-3">
                      <div className="font-semibold text-red-600">15-24 years</div>
                      <div className="text-muted-foreground">+50% premium</div>
                    </div>
                  </div>
                  <div className="bg-background rounded border p-3 text-xs max-w-xs">
                    <div className="font-semibold text-red-700">25+ years</div>
                    <div className="text-muted-foreground">+75% premium</div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Info Alert */}
        <div className="bg-muted/50 p-4 rounded-lg flex gap-3 border">
          <Info className="w-5 h-5 text-primary flex-shrink-0" />
          <p className="text-sm text-muted-foreground">
            This tool provides an indicative needs analysis. Final recommendations depend on scheme
            rules, underwriting, waiting periods, DSP/network arrangements, and client
            affordability.
          </p>
        </div>

        <FNAStepNavigation
          step={1}
          nextType="submit"
          nextLabel={submitLabel ?? (intakeMode ? 'Continue to submit' : undefined)}
          secondaryActions={
            intakeMode && onSaveDraft ? (
              <Button type="button" variant="outline" onClick={() => onSaveDraft(answers())}>
                Save progress
              </Button>
            ) : undefined
          }
        />
      </form>
    </Form>
  );
}
