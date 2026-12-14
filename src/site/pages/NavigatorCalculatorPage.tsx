/**
 * NavigatorCalculatorPage — /calculators/:id, one public calculator, logged
 * out.
 *
 * It opens empty: nobody's figures are on it until the visitor types theirs,
 * and nothing is worked out until the figures the answer needs are in. The
 * state comes from the same `readScreen` and `openingInputs` the admin
 * workspace uses, and the calculator itself is the admin's definition, so the
 * two give the same answer for the same figures.
 *
 * Figures stay in this page's memory. They are not put in the address or
 * stored, and leave the page only when the visitor asks for their report by
 * email (CalculatorReportForm), and then only to the `calculators` function
 * (§23.4). Download PDF builds the printed report here, from the figures on
 * screen, and hands it to the browser's print window: nothing is sent.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { SEO, createWebPageSchema } from '../../components/seo/SEO';
import { calculatorSEOKey, getSEOData } from '../../components/seo/seo-config';
import { NotFoundPage } from '../../components/pages/NotFoundPage';
import {
  PUBLIC_CALCULATORS,
  PUBLIC_CALCULATORS_PATH,
  relatedPublicCalculators,
  findPublicCalculator,
  type PublicCalculator,
} from '../../shared/calculators/publicCatalogue';
import { printCalculatorReport, reportDate } from '../../shared/calculators/report';
import { enterInput, readScreen } from '../../shared/calculators/screen';
import { openingInputs, type CalculatorValue } from '../../shared/calculators/types';
import { trackCalculatorEvent } from '../../utils/analytics';
import { CalculatorAnswer } from '../sections/CalculatorAnswer';
import { CalculatorNextStepPanel } from '../sections/CalculatorNextStepPanel';
import { CalculatorReportForm } from '../sections/CalculatorReportForm';
import { calculatorNextStep } from '../sections/calculatorNextStep';
import { CalculatorCards } from '../sections/CalculatorCards';
import { CalculatorFields } from '../sections/CalculatorFields';
import { calculatorPhoto } from '../sections/calculatorPhotos';
import { CalculatorHero, GENERAL_INFORMATION_LINE } from '../sections/CalculatorHero';
import '../styles/navigator.css';
import '../styles/sections.css';
import '../styles/calculators.css';

export function NavigatorCalculatorPage() {
  const { id } = useParams<{ id: string }>();
  const calculator = findPublicCalculator(id);
  if (!calculator) return <NotFoundPage />;
  // Keyed, so moving to another calculator starts it empty.
  return <CalculatorScreen key={calculator.id} calculator={calculator} />;
}

function CalculatorScreen({ calculator }: { calculator: PublicCalculator }) {
  const { definition, card } = calculator;
  const seoData = getSEOData(calculatorSEOKey(calculator.id));
  const [inputs, setInputs] = useState(() => openingInputs(definition));
  const [generation, setGeneration] = useState(0);
  const screen = useMemo(() => readScreen(definition, inputs), [definition, inputs]);

  const nextStep = calculatorNextStep(calculator.id, screen.result);

  // The funnel: opened, first figure, first answer, next step followed. Each
  // event names the calculator only; no figure is ever sent (§23.4).
  const reported = useRef(new Set<string>());
  const report = useCallback(
    (event: 'calculator_started' | 'calculator_answered') => {
      if (reported.current.has(event)) return;
      reported.current.add(event);
      trackCalculatorEvent(event, { calculator_id: calculator.id });
    },
    [calculator.id],
  );
  useEffect(() => {
    trackCalculatorEvent('calculator_view', { calculator_id: calculator.id });
  }, [calculator.id]);
  const answered = screen.result !== null;
  useEffect(() => {
    if (answered) report('calculator_answered');
  }, [answered, report]);

  const set = (key: string, value: CalculatorValue | undefined) => {
    report('calculator_started');
    setInputs((current) => enterInput(definition, current, key, value));
  };
  const reset = () => {
    setInputs(openingInputs(definition));
    setGeneration((current) => current + 1);
  };

  // The report is built in this page from the figures on screen and handed
  // to the browser's print window: nothing is sent or stored.
  const [reportWindow, setReportWindow] = useState<'opened' | 'blocked' | null>(null);
  const download = () => {
    if (!screen.result) return;
    const opened = printCalculatorReport({
      calculator: definition,
      values: inputs.values,
      result: screen.result,
      subjectName: '',
      preparedOn: reportDate(new Date()),
      notice: GENERAL_INFORMATION_LINE,
    });
    setReportWindow(opened ? 'opened' : 'blocked');
    if (opened) trackCalculatorEvent('calculator_pdf_opened', { calculator_id: calculator.id });
  };
  const others = relatedPublicCalculators(calculator.id);

  return (
    <div className="nw-site nw-base nwcl">
      <SEO
        title={seoData.title}
        description={seoData.description}
        keywords={seoData.keywords}
        canonicalUrl={seoData.canonicalUrl}
        ogType={seoData.ogType}
        structuredData={createWebPageSchema(
          seoData.title,
          seoData.description,
          seoData.canonicalUrl,
        )}
      />

      <CalculatorHero
        crumbs={[
          { label: 'Home', to: '/' },
          { label: 'Calculators', to: PUBLIC_CALCULATORS_PATH },
          { label: definition.title },
        ]}
        kicker={card.kicker}
        title={card.title}
        accent={card.accent}
        lead={definition.summary}
        photo={calculatorPhoto(calculator.id)}
      />

      <section className="nwcl-section nwcl-section--paper" aria-label={definition.title}>
        <div className="nw-wrap nwcl-work">
          <div className="nwcl-inputs">
            <div className="nwcl-panel">
              <div className="nwcl-panel-head">
                <h2 className="nwcl-panel-title">Your figures</h2>
                <button type="button" className="nw-outline nw-btn--sm" onClick={reset}>
                  Start again
                </button>
              </div>
              <CalculatorFields
                fields={screen.facts}
                values={inputs.values}
                unanswered={inputs.unanswered}
                generation={generation}
                onChange={set}
              />
            </div>
            {screen.assumptions.length > 0 && (
              <div className="nwcl-panel">
                <h2 className="nwcl-panel-title">Assumptions</h2>
                <p className="nwcl-panel-lead">
                  Filled in with our standard assumptions. Change any that do not fit you.
                </p>
                <CalculatorFields
                  fields={screen.assumptions}
                  values={inputs.values}
                  unanswered={inputs.unanswered}
                  generation={generation}
                  onChange={set}
                />
              </div>
            )}
          </div>
          <div className="nwcl-result">
            <CalculatorAnswer
              screen={screen}
              actions={
                <div className="nwcl-download">
                  <button type="button" className="nw-outline nw-btn--sm" onClick={download}>
                    Download PDF
                  </button>
                  <p className="nwcl-download-note" aria-live="polite">
                    {reportWindow === 'blocked'
                      ? 'Your browser blocked the report window. Allow pop-ups for this site and try again.'
                      : reportWindow === 'opened'
                        ? 'Choose "Save as PDF" in the print window to keep a copy.'
                        : ''}
                  </p>
                </div>
              }
              nextStep={
                nextStep && (
                  <>
                    <CalculatorNextStepPanel
                      step={nextStep}
                      onFollow={(link) =>
                        trackCalculatorEvent('calculator_next_step', {
                          calculator_id: calculator.id,
                          next_step: link.kind,
                        })
                      }
                    />
                    {/* Keyed, so "Start again" offers a fresh report too. */}
                    <CalculatorReportForm
                      key={generation}
                      calculatorId={calculator.id}
                      inputs={inputs}
                      onSent={() =>
                        trackCalculatorEvent('calculator_report_sent', {
                          calculator_id: calculator.id,
                        })
                      }
                    />
                  </>
                )
              }
            />
          </div>
        </div>
      </section>

      {others.length > 0 && (
        <section className="nwcl-section" aria-labelledby="nwcl-more-title">
          <div className="nw-wrap">
            <h2 id="nwcl-more-title" className="nwcl-section-title">
              More calculators
            </h2>
            <CalculatorCards calculators={others} />
            <p className="nwcl-more-all">
              <Link className="nwcl-text-link" to={PUBLIC_CALCULATORS_PATH}>
                See all {PUBLIC_CALCULATORS.length} calculators
              </Link>
            </p>
          </div>
        </section>
      )}
    </div>
  );
}

export default NavigatorCalculatorPage;
