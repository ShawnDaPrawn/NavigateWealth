/**
 * GA4 / dataLayer helpers. gtag is injected in App.tsx; dataLayer works with GTM.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: Record<string, unknown>[];
  }
}

/** Fired when the user lands on the dedicated consultation booking entry (UTMs optional). */
export function trackConsultationFlowStarted(params?: Record<string, unknown>) {
  const payload = { ...params };
  if (typeof window.gtag === 'function') {
    window.gtag('event', 'consultation_flow_started', payload);
  }
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: 'consultation_flow_started', ...payload });
}

/** The public calculators' funnel, in the order a visitor moves through it. */
export type CalculatorEvent =
  /** A calculator's page was opened. */
  | 'calculator_view'
  /** The first figure was entered. */
  | 'calculator_started'
  /** The first answer was shown. */
  | 'calculator_answered'
  /** A next step was followed from the answer: a consultation, a quote or "Take this further". */
  | 'calculator_next_step'
  /** "Email me my report" was sent. Says nothing about whom to. */
  | 'calculator_report_sent'
  /** Download PDF opened the printed report of the answer. */
  | 'calculator_pdf_opened';

/**
 * What a calculator event may carry: which calculator, and for a next step
 * which kind. Never a figure: a visitor's income, savings or age is personal
 * information and stays out of analytics (GUIDELINES §23.4). The payload is
 * built from these fields by name, so anything else passed is dropped.
 */
export interface CalculatorEventParams {
  calculator_id: string;
  /** Which kind of next step: a consultation, a quote, or the next calculator. */
  next_step?: 'consultation' | 'quote' | 'calculator';
}

export function trackCalculatorEvent(event: CalculatorEvent, params: CalculatorEventParams) {
  const payload: Record<string, string> = { calculator_id: params.calculator_id };
  if (params.next_step) payload.next_step = params.next_step;
  if (typeof window.gtag === 'function') {
    window.gtag('event', event, payload);
  }
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event, ...payload });
}
