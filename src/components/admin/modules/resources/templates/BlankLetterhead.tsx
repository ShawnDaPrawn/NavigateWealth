/**
 * The firm's letterhead, blank, as it prints: page one, and a sheet for the
 * pages after it. A blank letterhead prints any number of times, so its sheets
 * carry no page number; the Word file numbers its pages itself.
 *
 * The sheets are letter pages (`letter-page`, LETTER_CSS), so the print window
 * treats them as it treats a composed letter (printPdfPreview, isLetter). The
 * legal version is that letter's own letterhead and footer.
 */
import { DocumentLogo } from './DocumentLogo';
import { FORM_PAGE_MM } from './formDocument';
import { LETTER_CSS, LetterFooter, LetterheadBlock } from './LetterheadPdfLayout';
import {
  EVERYDAY_CONTACT,
  EVERYDAY_FOOTER,
  LEGAL_REFERENCES,
  type LetterheadVersion,
} from './letterheadParticulars';

/** On top of LETTER_CSS: the everyday version, the reference lines, the captions. */
const BLANK_CSS = `
    .pdf-viewport.nw-lh-sheets {
      min-height: 0;
      padding: 0;
      background: transparent;
      align-items: flex-start;
      gap: 8px;
    }
    .pdf-viewport .nw-lh-caption {
      font: 600 12px/1.4 system-ui, sans-serif;
      color: #5e6676;
      margin: 16px 0 0;
    }
    .pdf-viewport .nw-lh-caption:first-child { margin-top: 0; }

    .nw-lh-everyday {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 4mm;
      border-bottom: 1px solid var(--nw-purple);
    }
    .nw-lh-everyday-contact {
      text-align: right;
      font-size: 8.5px;
      line-height: 1.55;
      color: #4b5563;
    }

    .nw-lh-running {
      padding-bottom: 3mm;
      border-bottom: 1px solid var(--border);
    }

    .nw-lh-footer {
      position: absolute;
      bottom: var(--margin-bottom);
      left: var(--margin-left);
      right: var(--margin-right);
      height: var(--footer-height);
      border-top: 1px solid var(--border);
      padding-top: 3mm;
      font-size: 7.5px;
      line-height: 1.5;
      color: #9ca3af;
      text-align: center;
    }
    .nw-lh-footer p { margin: 0; }
    .nw-lh-footer p:first-child { color: #6b7280; }

    .nw-lh-refs {
      display: grid;
      grid-template-columns: 18mm 62mm;
      row-gap: 3.5mm;
      font-size: 10px;
      color: var(--muted);
    }
    .nw-lh-ref { display: contents; }
    .nw-lh-refs dt { font-weight: 600; }
    .nw-lh-refs dd { margin: 0; border-bottom: 1px solid #d1d5db; }

    @media print {
      .pdf-viewport .nw-lh-caption { display: none; }
    }
`;

/** Page one of the everyday letterhead: the logo, and how to reach us. */
function EverydayHead() {
  return (
    <div className="nw-lh-everyday">
      <DocumentLogo heightMm={FORM_PAGE_MM.logo} />
      <div className="nw-lh-everyday-contact">
        {EVERYDAY_CONTACT.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
    </div>
  );
}

function EverydayFooter() {
  return (
    <footer className="nw-lh-footer">
      {EVERYDAY_FOOTER.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </footer>
  );
}

/** Pages after the first: the logo, small, so a loose page still says whose it is. */
function RunningHead({ legal }: { legal: boolean }) {
  return (
    <div className={legal ? 'letter-continuation-header' : 'nw-lh-running'}>
      <DocumentLogo heightMm={FORM_PAGE_MM.runningLogo} />
    </div>
  );
}

function Sheet({
  version,
  first,
  caption,
}: {
  version: LetterheadVersion;
  first: boolean;
  caption: string;
}) {
  const legal = version === 'legal';
  return (
    <>
      <p className="nw-lh-caption">{caption}</p>
      <div className="letter-page" aria-label={caption}>
        <div className={`letter-content ${first ? '' : 'subsequent-page'}`}>
          {first && !legal && <EverydayHead />}
          {first && legal && (
            <>
              <LetterheadBlock />
              <dl className="nw-lh-refs">
                {LEGAL_REFERENCES.map((label) => (
                  <div key={label} className="nw-lh-ref">
                    <dt>{label}</dt>
                    <dd />
                  </div>
                ))}
              </dl>
            </>
          )}
          {!first && <RunningHead legal={legal} />}
          {legal ? <LetterFooter /> : <EverydayFooter />}
        </div>
      </div>
    </>
  );
}

export function BlankLetterhead({ version }: { version: LetterheadVersion }) {
  return (
    <div data-pdf-export-root="true" className="contents">
      <style dangerouslySetInnerHTML={{ __html: LETTER_CSS + BLANK_CSS }} />
      <div className="pdf-preview-container">
        <div className="pdf-viewport nw-lh-sheets">
          <Sheet version={version} first caption="Page 1" />
          <Sheet version={version} first={false} caption="Page 2 onwards" />
        </div>
      </div>
    </div>
  );
}

export default BlankLetterhead;
