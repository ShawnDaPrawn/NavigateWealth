/**
 * What the verification page shows for a will that was issued here: found by
 * the code on its pages, or by the file itself.
 *
 * The two say different things and are worded apart. A code that matches
 * shows that such a will was issued; it cannot show that the pages in hand
 * are the ones issued. A file that matches is the stored file, byte for byte.
 * Neither shows that the will was signed, or that no later will exists, and
 * both say so.
 */
import type { IssuedWill } from '../../utils/wills/verifyWill';
import { VerifyDocumentIcon } from './VerifyDocumentIcons';
import { ResultActions } from './VerifyDocumentResult';
import { formatVerifyDate } from './verifyDocumentDate';

const NOT_SHOWN =
  'It does not show that the will has been signed, or that it is the person’s latest will.';

function WillDetails({ will }: { will: IssuedWill }) {
  return (
    <div>
      <h3 className="nwvd-sub">Will Details</h3>
      <div className="nwvd-details">
        <div className="nwvd-cell nwvd-cell--wide">
          <p className="nwvd-cell-label">Name on the will</p>
          <p className="nwvd-cell-title">{will.testator}</p>
        </div>
        <div className="nwvd-cell">
          <p className="nwvd-cell-label">Issued</p>
          <p className="nwvd-cell-value">{formatVerifyDate(will.issuedAt)}</p>
        </div>
        <div className="nwvd-cell">
          <p className="nwvd-cell-label">Pages</p>
          <p className="nwvd-cell-value">{will.pages}</p>
        </div>
        <div className="nwvd-cell nwvd-cell--wide">
          <p className="nwvd-cell-label">Verification code</p>
          <p className="nwvd-cell-value nw-mono nwvd-code-whole">{will.code}</p>
        </div>
      </div>
    </div>
  );
}

interface ByCodeProps {
  will: IssuedWill;
  onReset: () => void;
}

export function VerifyWillByCode({ will, onReset }: ByCodeProps) {
  return (
    <div className="nwvd-result nwvd-result--verified nw-in">
      <div className="nwvd-banner nwvd-banner--ok">
        <span className="nwvd-banner-icon">
          <VerifyDocumentIcon name="checkCircle" size={22} />
        </span>
        <div className="nwvd-banner-copy">
          <p className="nwvd-banner-title">Will Issued</p>
          <p className="nwvd-banner-text">
            A will with this code was issued through Navigate Wealth. Compare the details below with
            the document you hold.
          </p>
        </div>
      </div>
      <WillDetails will={will} />
      <p className="nwvd-will-note">
        This checks the code only. To check that an electronic copy has not been changed, upload the
        PDF above. {NOT_SHOWN}
      </p>
      <button type="button" className="nw-outline nwvd-again nwvd-will-again" onClick={onReset}>
        Check Another Code
      </button>
    </div>
  );
}

interface ByFileProps {
  will: IssuedWill;
  hash: string;
  fileLabel: string;
  onReset: () => void;
}

export function VerifyWillByFile({ will, hash, fileLabel, onReset }: ByFileProps) {
  return (
    <div className="nwvd-result nwvd-result--verified nw-in">
      <div className="nwvd-banner nwvd-banner--ok">
        <span className="nwvd-banner-icon">
          <VerifyDocumentIcon name="checkCircle" size={22} />
        </span>
        <div className="nwvd-banner-copy">
          <div className="nwvd-banner-row">
            <p className="nwvd-banner-title">Document Verified</p>
            <span className="nwvd-match nwvd-match--signed">Issued Will</span>
          </div>
          <p className="nwvd-banner-text">
            This file is a will issued through Navigate Wealth, and it has not been changed since it
            was issued.
          </p>
        </div>
      </div>
      <WillDetails will={will} />
      <p className="nwvd-will-note">{NOT_SHOWN}</p>
      <div className="nwvd-hash">
        <p className="nwvd-hash-label nw-mono">Fingerprint · SHA-256</p>
        <p className="nwvd-hash-value nw-mono">{hash}</p>
      </div>
      <ResultActions fileLabel={fileLabel} label="Verify Another Document" onReset={onReset} />
    </div>
  );
}
