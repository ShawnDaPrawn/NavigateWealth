/**
 * The photograph of each public calculator: one per calculator, from the
 * generated series in `src/assets/calculator-cards/` (README there holds the
 * art direction). Each is served as `calc-<id>` once `npm run
 * optimize:images` has built its variants.
 *
 * A calculator is published only with a photograph of its own:
 * `calculatorPhotos.test.ts` fails if a public calculator has none.
 */
import { getOptimizedFallbackUrl } from '../../utils/optimizedImages';

export interface CalculatorPhoto {
  src: string;
  imageKey: string;
}

export function calculatorPhoto(id: string): CalculatorPhoto {
  const imageKey = `calc-${id}`;
  return { src: getOptimizedFallbackUrl(imageKey), imageKey };
}
