/**
 * FNA Route Mounter — Lazy Loading
 *
 * All FNA route modules are dynamically imported on first request.
 */

import { lazy } from './lazy-router.ts';
import type { Hono } from 'npm:hono';

export function mountFnaRoutes(app: Hono) {
  lazy(app, '/fna/batch-status', () => import('./fna-batch-status-routes.ts'));
  lazy(app, '/fna-intake', () => import('./fna-intake-routes.ts'));

  lazy(app, '/ina/investment', () => import('./investment-ina-routes.ts'));
  lazy(app, '/risk-planning-fna', () => import('./risk-planning-fna-routes.ts'));
  lazy(app, '/retirement-fna', () => import('./retirement-fna-routes.ts'));
  lazy(app, '/estate-planning-fna', () => import('./estate-planning-fna-routes.ts'));
  lazy(app, '/tax-planning-fna', () => import('./tax-planning-fna-routes.ts'));
  lazy(app, '/medical-fna', () => import('./medical-fna-routes.ts'));
}
