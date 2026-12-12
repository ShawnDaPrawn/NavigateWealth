/**
 * Email Signature Generator
 *
 * One signature design in the website's Navigator look, left-aligned, in a
 * light or a dark theme, carrying the True North logo. It leaves the admin
 * three ways: copied (as formatted text, ready to paste into a mail app's
 * signature settings), as a PNG image, or as an HTML file.
 *
 * WHAT LIVES WHERE
 * - `emailSignature/signatureModel.ts` — fields, themes, palettes, defaults.
 * - `emailSignature/signatureHtml.ts` — the email-safe HTML.
 * - `emailSignature/signatureImage.ts` — the same design drawn as a PNG.
 * - This file holds the state the panels share and the handlers that change
 *   it; the panels own no state.
 *
 * It replaced four templates (Modern, Elegant, Bold, Navigate) and free
 * colour pickers in December 2026: one firm, one signature.
 *
 * Guidelines:
 *   §7    — Presentation layer (no business logic in UI)
 *   §8.5  — House design rules (rule 7: the real logo)
 *   §23.1 — The disclaimer and FSP line are regulated wording; their defaults
 *           are kept verbatim.
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Label } from '../../../../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { DsButton, DsSegmented } from '../../../layout/page';

import { toast } from 'sonner';
import {
  type SavedFormat,
  type SignatureData,
  type SignatureTheme,
  DEFAULT_DATA,
  FORMAT_FIELD_KEYS,
  FORMAT_STORAGE_KEY,
  SITE_ORIGIN,
  pickFormatFields,
  signatureFileStem,
} from './emailSignature/signatureModel';
import { generateSignatureHtml, resolveLogoSrc } from './emailSignature/signatureHtml';
import { renderSignaturePng } from './emailSignature/signatureImage';

import { SignatureFormPanel } from './emailSignature/SignatureFormPanel';
import { SignaturePreviewPanel } from './emailSignature/SignaturePreviewPanel';
import { PreviewDialog } from './emailSignature/PreviewDialog';
import { SaveFormatDialog } from './emailSignature/SaveFormatDialog';

const THEME_OPTIONS = [
  { value: 'light' as const, label: 'Light' },
  { value: 'dark' as const, label: 'Dark' },
];

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Plain-text version for the clipboard's text/plain slot. */
function signatureAsText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return Array.from(doc.querySelectorAll('td'))
    .filter((td) => !td.querySelector('td') && td.textContent?.trim())
    .map((td) => td.textContent!.replace(/\u00a0/g, ' ').trim())
    .join('\n');
}

export function EmailSignatureGenerator() {
  const [data, setData] = useState<SignatureData>({ ...DEFAULT_DATA });
  const [theme, setTheme] = useState<SignatureTheme>('light');
  const [loadedFormatId, setLoadedFormatId] = useState('');
  const [copied, setCopied] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [customLogoAspect, setCustomLogoAspect] = useState<number | null>(null);

  const [savedFormats, setSavedFormats] = useState<SavedFormat[]>([]);
  const [saveFormatOpen, setSaveFormatOpen] = useState(false);
  const [formatName, setFormatName] = useState('');

  const logoFileRef = useRef<HTMLInputElement>(null);
  // The "Copied" label clears itself after two seconds. The timer is cancelled
  // on unmount so it never updates a component that is gone.
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  useEffect(() => {
    try {
      const stored = localStorage.getItem(FORMAT_STORAGE_KEY);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed)) setSavedFormats(parsed as SavedFormat[]);
      }
    } catch {
      // ignore corrupt storage
    }
  }, []);

  // A custom logo's proportions, so the exported <img> can carry a width
  // (Outlook for Windows ignores a height on its own).
  useEffect(() => {
    const src = data.logoUrl.trim();
    setCustomLogoAspect(null);
    if (!src || typeof Image === 'undefined') return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live && img.naturalHeight) setCustomLogoAspect(img.naturalWidth / img.naturalHeight);
    };
    img.src = src;
    return () => {
      live = false;
    };
  }, [data.logoUrl]);

  // Any edit moves the form away from the loaded format, so the "Saved format"
  // select lets go of it — choosing it again then re-applies it.
  const updateField = useCallback(
    <K extends keyof SignatureData>(field: K, value: SignatureData[K]) => {
      setData((prev) => ({ ...prev, [field]: value }));
      setLoadedFormatId('');
    },
    [],
  );

  const changeTheme = useCallback((next: SignatureTheme) => {
    setTheme(next);
    setLoadedFormatId('');
  }, []);

  const resetForm = useCallback(() => {
    setData({ ...DEFAULT_DATA });
    setTheme('light');
    setLoadedFormatId('');
    toast.success('Form reset to defaults');
  }, []);

  const previewLogoSrc = resolveLogoSrc(data, theme, '');

  const previewHtml = useMemo(
    () => generateSignatureHtml(data, theme, { assetOrigin: '', customLogoAspect }),
    [data, theme, customLogoAspect],
  );
  const exportHtml = useMemo(
    () => generateSignatureHtml(data, theme, { assetOrigin: SITE_ORIGIN, customLogoAspect }),
    [data, theme, customLogoAspect],
  );

  const flashCopied = useCallback(() => {
    setCopied(true);
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 2000);
  }, []);

  /**
   * Copies the signature as formatted text where the browser allows it, so it
   * pastes into Outlook, Gmail or Apple Mail as a signature rather than as
   * code. Browsers without rich clipboard writes get the HTML source.
   */
  const handleCopySignature = useCallback(async () => {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([exportHtml], { type: 'text/html' }),
            'text/plain': new Blob([signatureAsText(exportHtml)], { type: 'text/plain' }),
          }),
        ]);
        toast.success('Signature copied. Paste it into your mail app’s signature settings.');
      } else {
        await navigator.clipboard.writeText(exportHtml);
        toast.success('Signature HTML copied');
      }
      flashCopied();
    } catch {
      toast.error('Could not copy. Check the browser’s clipboard permission.');
    }
  }, [exportHtml, flashCopied]);

  const handleCopySource = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(exportHtml);
      toast.success('HTML source copied');
    } catch {
      toast.error('Could not copy. Check the browser’s clipboard permission.');
    }
  }, [exportHtml]);

  const handleDownloadHtml = useCallback(() => {
    const doc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Email signature — ${data.fullName.trim().replace(/[<>&]/g, '') || 'Navigate Wealth'}</title>
</head>
<body style="margin:0;padding:32px 24px;background-color:#ffffff;">
${exportHtml}
</body>
</html>
`;
    downloadBlob(new Blob([doc], { type: 'text/html' }), `${signatureFileStem(data, theme)}.html`);
    toast.success('HTML file downloaded');
  }, [exportHtml, data, theme]);

  const handleDownloadImage = useCallback(async () => {
    setImageBusy(true);
    try {
      const blob = await renderSignaturePng(data, theme, previewLogoSrc);
      downloadBlob(blob, `${signatureFileStem(data, theme)}.png`);
      toast.success('Image downloaded');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The image could not be created.');
    } finally {
      setImageBusy(false);
    }
  }, [data, theme, previewLogoSrc]);

  // ── Saved formats ──────────────────────────────────────────────────────────

  const persistFormats = (formats: SavedFormat[]) => {
    setSavedFormats(formats);
    try {
      localStorage.setItem(FORMAT_STORAGE_KEY, JSON.stringify(formats));
    } catch {
      /* quota */
    }
  };

  const handleSaveFormat = () => {
    if (!formatName.trim()) return;
    const fields: Record<string, unknown> = {};
    FORMAT_FIELD_KEYS.forEach((k) => {
      fields[k] = data[k];
    });
    const newFormat: SavedFormat = {
      id: crypto.randomUUID(),
      name: formatName.trim(),
      createdAt: new Date().toISOString(),
      theme,
      fields,
    };
    persistFormats([...savedFormats, newFormat]);
    setFormatName('');
    setSaveFormatOpen(false);
    toast.success(`Format "${newFormat.name}" saved`);
  };

  const handleLoadFormat = (format: SavedFormat) => {
    setTheme(format.theme === 'dark' ? 'dark' : 'light');
    setData((prev) => ({ ...prev, ...pickFormatFields(format.fields ?? {}) }));
    toast.success(`Format "${format.name}" loaded`);
  };

  const handleDeleteFormat = (id: string) => {
    persistFormats(savedFormats.filter((f) => f.id !== id));
    toast.success('Format deleted');
  };

  // ── Logo ───────────────────────────────────────────────────────────────────

  const handleLogoUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      // Reset so the same file can be chosen again.
      e.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
        toast.error('Choose a PNG, JPG, GIF or WebP image. Mail apps do not show SVG.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = ev.target?.result;
        if (typeof result === 'string') {
          updateField('logoUrl', result);
          toast.success('Logo uploaded');
        }
      };
      reader.readAsDataURL(file);
    },
    [updateField],
  );

  const handleClearLogo = useCallback(() => {
    updateField('logoUrl', '');
    toast.success('Using the Navigate Wealth logo');
  }, [updateField]);

  const isReady = data.fullName.trim().length > 0;

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="ds-card overflow-hidden">
        <div className="ds-card-h flex-wrap">
          <h3>Email signature generator</h3>
          <div className="flex flex-wrap gap-1.5">
            <DsButton size="sm" variant="ghost" onClick={resetForm}>
              Reset
            </DsButton>
            <DsButton
              size="sm"
              onClick={() => {
                setFormatName('');
                setSaveFormatOpen(true);
              }}
            >
              Save signature format
            </DsButton>
          </div>
        </div>
        <div className="ds-card-b space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-nw-ink">Theme</span>
              <DsSegmented
                label="Theme"
                value={theme}
                onChange={changeTheme}
                options={THEME_OPTIONS}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sig-format" className="text-xs">
                Saved format
              </Label>
              <div className="flex gap-1.5">
                <Select
                  value={loadedFormatId}
                  onValueChange={(id) => {
                    const format = savedFormats.find((f) => f.id === id);
                    if (format) {
                      setLoadedFormatId(id);
                      handleLoadFormat(format);
                    }
                  }}
                  disabled={savedFormats.length === 0}
                >
                  <SelectTrigger id="sig-format" className="min-w-0 flex-1">
                    <SelectValue placeholder={savedFormats.length ? 'Choose' : 'None saved'} />
                  </SelectTrigger>
                  <SelectContent>
                    {savedFormats.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {loadedFormatId && (
                  <DsButton
                    size="sm"
                    variant="ghost"
                    className="h-9"
                    aria-label="Delete saved format"
                    onClick={() => {
                      handleDeleteFormat(loadedFormatId);
                      setLoadedFormatId('');
                    }}
                  >
                    Delete
                  </DsButton>
                )}
              </div>
            </div>
          </div>

          <SignatureFormPanel
            data={data}
            logoFileRef={logoFileRef}
            updateField={updateField}
            logoPreviewSrc={resolveLogoSrc(data, 'light', '')}
            onLogoUpload={handleLogoUpload}
            onClearLogo={handleClearLogo}
          />
        </div>
      </section>

      <SignaturePreviewPanel
        theme={theme}
        copied={copied}
        imageBusy={imageBusy}
        showSource={showSource}
        setShowSource={setShowSource}
        previewHtml={previewHtml}
        exportHtml={exportHtml}
        onCopySignature={handleCopySignature}
        onCopySource={handleCopySource}
        onDownloadHtml={handleDownloadHtml}
        onDownloadImage={handleDownloadImage}
        onFullPreview={() => setPreviewOpen(true)}
        isReady={isReady}
      />

      <PreviewDialog
        data={data}
        theme={theme}
        copied={copied}
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        previewHtml={previewHtml}
        onCopySignature={handleCopySignature}
        onDownloadHtml={handleDownloadHtml}
      />

      <SaveFormatDialog
        theme={theme}
        open={saveFormatOpen}
        onOpenChange={setSaveFormatOpen}
        formatName={formatName}
        setFormatName={setFormatName}
        logoPreviewSrc={previewLogoSrc}
        onSaveFormat={handleSaveFormat}
      />
    </div>
  );
}
