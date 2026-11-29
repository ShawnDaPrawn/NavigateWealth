/**
 * Registers: every register a Category I provider keeps. The landing lists
 * them by group; one register opens as a page of its own (?register=<id>).
 */
import type { CompliancePages } from '../pages';
import { RegisterPage } from './RegisterPage';
import { RegistersLanding } from './RegistersLanding';

export function RegistersTab({ pages }: { pages: CompliancePages }) {
  if (pages.registerId) return <RegisterPage registerId={pages.registerId} pages={pages} />;
  return <RegistersLanding pages={pages} />;
}
