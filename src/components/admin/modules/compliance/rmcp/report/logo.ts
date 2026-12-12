/**
 * The logo as a PNG the PDF can embed. The brand file is an SVG, which jsPDF
 * cannot draw, so it is rasterised here at print resolution. Null when the
 * browser cannot do it: the PDF then carries the name in type instead.
 */
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import { REPORT_LOGO } from './ReportDocument';

/** 1600px wide: sharp at the 41–74mm the PDFs print it. */
const WIDTH = 1600;
const ASPECT = BRAND_LOGO.aspect;

export function loadReportLogo(src: string = REPORT_LOGO): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const image = new Image();
      const done = (value: string | null) => {
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => done(null), 4000);
      image.onerror = () => done(null);
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = WIDTH;
          canvas.height = Math.round(WIDTH / ASPECT);
          const context = canvas.getContext('2d');
          if (!context) return done(null);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const url = canvas.toDataURL('image/png');
          done(url.startsWith('data:image/png') ? url : null);
        } catch {
          done(null);
        }
      };
      image.src = src;
    } catch {
      resolve(null);
    }
  });
}
