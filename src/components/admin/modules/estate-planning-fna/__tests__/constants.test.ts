import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TAX_YEAR } from '../../../../../shared/tax/taxYear';
import { ESTATE_PLANNING_CONSTANTS } from '../constants';

describe('estate-planning-fna/constants', () => {
  it('ESTATE_PLANNING_CONSTANTS has ESTATE_DUTY_RATE', () => {
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_RATE).toBe(0.2);
  });

  it('ESTATE_PLANNING_CONSTANTS has a positive ESTATE_DUTY_ABATEMENT', () => {
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_ABATEMENT).toBeGreaterThan(0);
  });

  it('ESTATE_PLANNING_CONSTANTS has executor fee and conveyancing defaults', () => {
    expect(ESTATE_PLANNING_CONSTANTS.DEFAULT_EXECUTOR_FEE_PERCENTAGE).toBeGreaterThan(0);
    expect(ESTATE_PLANNING_CONSTANTS.DEFAULT_CONVEYANCING_FEE_PER_PROPERTY).toBeGreaterThan(0);
  });

  it('ESTATE_PLANNING_CONSTANTS has liquidity thresholds', () => {
    expect(ESTATE_PLANNING_CONSTANTS.LIQUIDITY_SHORTFALL_SEVERE_THRESHOLD).toBe(500000);
    expect(ESTATE_PLANNING_CONSTANTS.LIQUIDITY_SHORTFALL_SEVERE_RATIO).toBe(0.25);
  });

  it('ESTATE_PLANNING_CONSTANTS has the 2026/27 statutory values', () => {
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_UPPER_RATE).toBe(0.25);
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_UPPER_RATE_THRESHOLD).toBe(30_000_000);
    expect(ESTATE_PLANNING_CONSTANTS.VAT_RATE).toBe(0.15);
    expect(ESTATE_PLANNING_CONSTANTS.CGT_DEATH_EXCLUSION).toBe(440_000);
    expect(ESTATE_PLANNING_CONSTANTS.CGT_PRIMARY_RESIDENCE_EXCLUSION).toBe(3_000_000);
  });

  it('ESTATE_PLANNING_CONSTANTS CGT inclusion rate is 0.4', () => {
    expect(ESTATE_PLANNING_CONSTANTS.CGT_INCLUSION_RATE_INDIVIDUAL).toBe(0.4);
  });

  it('reads the statutory figures from the shared tax-year table', () => {
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_RATE).toBe(TAX_YEAR.estateDuty.rate);
    expect(ESTATE_PLANNING_CONSTANTS.ESTATE_DUTY_ABATEMENT).toBe(TAX_YEAR.estateDuty.abatement);
    expect(ESTATE_PLANNING_CONSTANTS.MAX_PORTED_ABATEMENT).toBe(TAX_YEAR.estateDuty.abatement);
    expect(ESTATE_PLANNING_CONSTANTS.CGT_DEATH_EXCLUSION).toBe(
      TAX_YEAR.capitalGains.deathExclusion,
    );
    expect(ESTATE_PLANNING_CONSTANTS.DEFAULT_CGT_MARGINAL_RATE).toBe(0.45);
  });

  // The Edge Function cannot import the shared table (it is at its size
  // limit), so the defaults it gives a new estate analysis are a copy. This
  // fails when a Budget changes the table and the copy is left behind.
  it('agrees with the defaults the server gives a new analysis', () => {
    const server = readFileSync(
      resolve(process.cwd(), 'src/supabase/functions/server/estate-planning-fna-session-routes.ts'),
      'utf8',
    );
    const serverDefault = (key: string) => {
      const match = server.match(new RegExp(`${key}:\\s*([\\d._]+)`));
      if (!match) throw new Error(`No server default for ${key}`);
      return Number(match[1].replace(/_/g, ''));
    };
    expect(serverDefault('estateDutyRate')).toBe(TAX_YEAR.estateDuty.rate);
    expect(serverDefault('estateDutyAbatement')).toBe(TAX_YEAR.estateDuty.abatement);
    expect(serverDefault('cgtInclusionRate')).toBe(TAX_YEAR.capitalGains.inclusionRate.individual);
    expect(serverDefault('cgtMarginalRate')).toBe(
      ESTATE_PLANNING_CONSTANTS.DEFAULT_CGT_MARGINAL_RATE,
    );
  });
});
