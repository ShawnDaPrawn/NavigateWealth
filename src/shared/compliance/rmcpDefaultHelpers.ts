/** Compact constructors for the default RMCP frameworks. */
import type {
  AnswerSource,
  DueDiligenceRequirement,
  Need,
  RmcpFactor,
  RmcpQuestion,
} from './rmcp.ts';

/** The third item forces a rating: `true` is always High, `'medium'` is at least Medium. */
type AnswerTuple = [label: string, points: number, floor?: boolean | 'medium'];

export function question(
  id: string,
  text: string,
  answers: AnswerTuple[],
  source?: AnswerSource,
): RmcpQuestion {
  return {
    id,
    text,
    ...(source ? { source } : {}),
    answers: answers.map(([label, points, floor]) => ({
      label,
      points,
      ...(floor === true ? { alwaysHigh: true } : {}),
      ...(floor === 'medium' ? { atLeastMedium: true } : {}),
    })),
  };
}

export function factor(
  id: string,
  name: string,
  description: string,
  weight: number,
  questions: RmcpQuestion[],
): RmcpFactor {
  return { id, name, description, weight, questions };
}

const NEED: Record<string, Need> = { r: 'required', o: 'optional', n: 'none' };

/** `needs` is one letter per rating, low to high: r(equired), o(ptional), n(one). */
export function requirement(
  id: string,
  name: string,
  basis: string,
  needs: string,
  statutory?: boolean,
): DueDiligenceRequirement {
  return {
    id,
    name,
    basis,
    low: NEED[needs[0]],
    medium: NEED[needs[1]],
    high: NEED[needs[2]],
    ...(statutory ? { statutory: true } : {}),
  };
}
