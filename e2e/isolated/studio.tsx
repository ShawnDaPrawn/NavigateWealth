// Separate Vite entry for the isolated test build only. Use the real editor
// and PDF worker. Replace the parent wizard's storage and delivery boundary.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { assertLocal, PROJECT } from './origins';
import '../../src/index.css';
import { PDFViewer } from '../../src/components/admin/modules/esign/components/PDFViewer';
import { PrepareFormStudio } from '../../src/components/admin/modules/esign/components/PrepareFormStudio';
import type { EsignEnvelope, SignerFormData } from '../../src/components/admin/modules/esign/types';

assertLocal(location.origin);
if (import.meta.env.VITE_SUPABASE_PROJECT_ID !== PROJECT)
  throw new Error('Expected the isolated project');

const signers: SignerFormData[] = ['Cedar', 'Maple'].map((name) => ({
  name,
  recipientKey: 'recipient-' + name,
  email: name + '@example.invalid',
  otpRequired: true,
}));
const draft: EsignEnvelope = {
  id: 'placement',
  title: 'Synthetic two-page form',
  client_id: 'profile',
  document_id: 'pages',
  status: 'draft',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  fields: JSON.parse(sessionStorage.getItem('saved-fields') ?? '[]'),
};

function Reader() {
  const [url, setUrl] = useState('/pages.pdf');
  return (
    <div className="flex flex-col h-full">
      <button onClick={() => setUrl('/replacement.pdf')}>Open replacement</button>
      <PDFViewer documentUrl={url} readOnly />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  location.search === '?reader' ? (
    <Reader />
  ) : (
    <PrepareFormStudio
      envelope={draft}
      signers={signers}
      documentUrl="/pages.pdf"
      onSaveFields={async (fields) => {
        if (sessionStorage.getItem('refuse-save')) {
          sessionStorage.setItem('save-refused', 'yes');
          return false;
        }
        sessionStorage.setItem('saved-fields', JSON.stringify(fields));
        return true;
      }}
    />
  ),
);
