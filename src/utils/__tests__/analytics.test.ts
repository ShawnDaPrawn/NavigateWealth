// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { trackCalculatorEvent, trackConsultationFlowStarted } from '../analytics';

describe('trackConsultationFlowStarted', () => {
  beforeEach(() => {
    // Clear window properties before each test
    delete (window as { gtag?: unknown }).gtag;
    delete (window as { dataLayer?: unknown }).dataLayer;
  });

  it('pushes event to dataLayer when gtag is absent', () => {
    trackConsultationFlowStarted({ source: 'homepage' });
    expect(window.dataLayer).toBeDefined();
    expect(window.dataLayer![0]).toMatchObject({
      event: 'consultation_flow_started',
      source: 'homepage',
    });
  });

  it('calls gtag when available', () => {
    const gtag = vi.fn();
    (window as { gtag?: unknown }).gtag = gtag;
    trackConsultationFlowStarted({ campaign: 'spring' });
    expect(gtag).toHaveBeenCalledWith('event', 'consultation_flow_started', { campaign: 'spring' });
  });

  it('appends to existing dataLayer array', () => {
    window.dataLayer = [{ event: 'previous_event' }];
    trackConsultationFlowStarted();
    expect(window.dataLayer).toHaveLength(2);
    expect(window.dataLayer[1]).toMatchObject({ event: 'consultation_flow_started' });
  });

  it('works without params', () => {
    expect(() => trackConsultationFlowStarted()).not.toThrow();
    expect(window.dataLayer![0]).toMatchObject({ event: 'consultation_flow_started' });
  });
});

describe('trackCalculatorEvent', () => {
  beforeEach(() => {
    delete (window as { gtag?: unknown }).gtag;
    delete (window as { dataLayer?: unknown }).dataLayer;
  });

  it('sends the calculator and the next step, and nothing else', () => {
    const gtag = vi.fn();
    (window as { gtag?: unknown }).gtag = gtag;
    // A figure smuggled past the type is dropped, not sent.
    const params = { calculator_id: 'retirement', next_step: 'quote', income: 60000 } as Parameters<
      typeof trackCalculatorEvent
    >[1];
    trackCalculatorEvent('calculator_next_step', params);
    expect(gtag).toHaveBeenCalledWith('event', 'calculator_next_step', {
      calculator_id: 'retirement',
      next_step: 'quote',
    });
    expect(window.dataLayer![0]).toEqual({
      event: 'calculator_next_step',
      calculator_id: 'retirement',
      next_step: 'quote',
    });
  });

  it('leaves the next step out when there is none', () => {
    trackCalculatorEvent('calculator_view', { calculator_id: 'income-tax' });
    expect(window.dataLayer![0]).toEqual({ event: 'calculator_view', calculator_id: 'income-tax' });
  });
});
