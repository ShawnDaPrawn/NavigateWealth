/**
 * Investment INA — Step 1: Information Gathering
 *
 * Client values come from the client keys through the shared review prefill
 * (form id `investment-ina-step1`), the same path every FNA uses. The list of
 * discretionary investments comes from the client's policy records, loaded by
 * the wizard. Nothing is applied without the adviser seeing it.
 */

import { useEffect, useState } from 'react';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import { SegmentedList } from '../../../layout/page';
import { FNASectionTrigger, FNAStep1Problems, FNAStepNavigation } from '../../fna';
import type { FNAStep1Problem } from '../../fna';
import { useFormPrefill } from '../../form-prefill';
import type { InvestmentINAInputs } from '../types';
import {
  ClientOverviewSection,
  DiscretionaryInvestmentsSection,
  GoalsSection,
  RiskProfileSection,
} from './step1/INAInformationSections';
import { findINAStep1Problem, INA_STEP1_TABS, type INAStep1Tab } from './step1/inaStep1Validation';

interface Step1Props {
  clientId: string;
  inputs: Partial<InvestmentINAInputs>;
  onChange: (updates: Partial<InvestmentINAInputs>) => void;
  onNext: () => void;
  /** False once the adviser has already reviewed the client record in this wizard. */
  autoStartPrefill: boolean;
  isCalculating?: boolean;
}

export function Step1InformationGathering({
  clientId,
  inputs,
  onChange,
  onNext,
  autoStartPrefill,
  isCalculating = false,
}: Step1Props) {
  const [activeTab, setActiveTab] = useState<INAStep1Tab>('overview');
  const [prefillStarted, setPrefillStarted] = useState(false);
  // Set by a refused "Run calculation". From then on the notice follows the
  // inputs, so it clears as soon as the adviser fixes what it names.
  const [checked, setChecked] = useState(false);
  const found = checked ? findINAStep1Problem(inputs) : null;
  const problem: FNAStep1Problem | null = found
    ? {
        section: found.tab,
        label: INA_STEP1_TABS.find((tab) => tab.id === found.tab)?.label ?? found.tab,
        detail: found.message,
      }
    : null;

  // The review stays available throughout; only the automatic start is gated.
  const { PrefillUI, startPrefill } = useFormPrefill({
    clientId,
    formId: 'investment-ina-step1',
    currentValues: inputs as Record<string, unknown>,
    onApplyValues: (values) => onChange(values as Partial<InvestmentINAInputs>),
  });

  useEffect(() => {
    if (autoStartPrefill && clientId && !prefillStarted) {
      setPrefillStarted(true);
      void startPrefill();
    }
  }, [autoStartPrefill, clientId, prefillStarted, startPrefill]);

  const handleNext = () => {
    const next = findINAStep1Problem(inputs);
    if (next) {
      setChecked(true);
      setActiveTab(next.tab);
      return;
    }
    onNext();
  };

  return (
    <div className="space-y-6">
      {PrefillUI}

      <FNAStep1Problems
        problems={problem ? [problem] : []}
        onOpen={(tab) => setActiveTab(tab as INAStep1Tab)}
      />

      <Tabs
        value={activeTab}
        onValueChange={(tab) => setActiveTab(tab as INAStep1Tab)}
        className="w-full"
      >
        <SegmentedList aria-label="Information sections">
          {INA_STEP1_TABS.map((tab) => (
            <FNASectionTrigger
              key={tab.id}
              value={tab.id}
              label={tab.label}
              hasProblem={problem?.section === tab.id}
            />
          ))}
        </SegmentedList>

        <TabsContent value="overview" className="mt-6">
          <ClientOverviewSection inputs={inputs} updateInputs={onChange} />
        </TabsContent>
        <TabsContent value="investments" className="mt-6">
          <DiscretionaryInvestmentsSection inputs={inputs} />
        </TabsContent>
        <TabsContent value="risk-profile" className="mt-6">
          <RiskProfileSection inputs={inputs} updateInputs={onChange} />
        </TabsContent>
        <TabsContent value="goals" className="mt-6">
          <GoalsSection inputs={inputs} updateInputs={onChange} />
        </TabsContent>
      </Tabs>

      <FNAStepNavigation step={1} onNext={handleNext} isBusy={isCalculating} />
    </div>
  );
}
