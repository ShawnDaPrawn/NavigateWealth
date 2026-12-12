/**
 * The left column: every field that feeds the signature.
 *
 * Presentational — it owns no state; everything it needs arrives as a prop.
 * Colour is not a field: the one signature design takes its colours from the
 * theme (see `signatureModel.ts`).
 */
import type { ChangeEvent, ReactNode, RefObject } from 'react';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import { Switch } from '../../../../../ui/switch';
import { Textarea } from '../../../../../ui/textarea';
import { DsButton } from '../../../../layout/page';
import { type SignatureData, FSP_TAGLINE, LOGO_SIZE } from './signatureModel';

interface SignatureFormPanelProps {
  data: SignatureData;
  logoFileRef: RefObject<HTMLInputElement>;
  updateField: <K extends keyof SignatureData>(field: K, value: SignatureData[K]) => void;
  /** The logo as the preview shows it, for the thumbnail. */
  logoPreviewSrc: string;
  onLogoUpload: (e: ChangeEvent<HTMLInputElement>) => void;
  onClearLogo: () => void;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2.5 block text-[13.5px] font-semibold text-nw-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({
  id,
  label,
  required,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
        {required && (
          <span className="text-[var(--nw-danger)]" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </Label>
      {children}
    </div>
  );
}

export function SignatureFormPanel({
  data,
  logoFileRef,
  updateField,
  logoPreviewSrc,
  onLogoUpload,
  onClearLogo,
}: SignatureFormPanelProps) {
  const text = (field: keyof SignatureData, id: string, placeholder: string) => (
    <Input
      id={id}
      value={data[field] as string}
      onChange={(e) => updateField(field, e.target.value as never)}
      placeholder={placeholder}
      className="h-9"
    />
  );

  const customLogo = data.logoUrl.trim();
  const uploaded = customLogo.startsWith('data:');

  return (
    <div className="space-y-6">
      <Group title="Personal details">
        <Field id="sig-name" label="Full name" required>
          <Input
            id="sig-name"
            value={data.fullName}
            onChange={(e) => updateField('fullName', e.target.value)}
            placeholder="e.g. John Smith"
            className="h-9"
            aria-required="true"
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="sig-title" label="Job title">
            {text('jobTitle', 'sig-title', 'e.g. Financial Adviser')}
          </Field>
          <Field id="sig-quals" label="Qualifications">
            {text('qualifications', 'sig-quals', 'e.g. CFP®, B.Com (Hons)')}
          </Field>
        </div>
      </Group>

      <Group title="Contact details">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="sig-email" label="Email">
            {text('email', 'sig-email', 'name@navigatewealth.co')}
          </Field>
          <Field id="sig-website" label="Website">
            {text('website', 'sig-website', 'www.navigatewealth.co')}
          </Field>
          <Field id="sig-phone" label="Office phone">
            {text('phone', 'sig-phone', '+27 12 000 0000')}
          </Field>
          <Field id="sig-mobile" label="Mobile">
            {text('mobile', 'sig-mobile', '+27 82 000 0000')}
          </Field>
        </div>
        <Field id="sig-address" label="Address">
          {text('address', 'sig-address', 'e.g. 25 Sovereign Drive, Pretoria, 0157')}
        </Field>
      </Group>

      <Group title="Social profiles">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field id="sig-linkedin" label="LinkedIn">
            {text('linkedinUrl', 'sig-linkedin', 'https://linkedin.com/in/...')}
          </Field>
          <Field id="sig-instagram" label="Instagram">
            {text('instagramUrl', 'sig-instagram', 'https://instagram.com/...')}
          </Field>
          <Field id="sig-x" label="X">
            {text('xUrl', 'sig-x', 'https://x.com/...')}
          </Field>
        </div>
      </Group>

      <Group title="Logo">
        <input
          ref={logoFileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          aria-label="Upload a logo image"
          onChange={onLogoUpload}
        />
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-14 w-[210px] max-w-full shrink-0 items-center justify-center rounded-[var(--nw-r-md)] border border-nw-line bg-white px-3">
            {logoPreviewSrc ? (
              <img
                src={logoPreviewSrc}
                alt="Signature logo"
                className="max-h-8 max-w-full object-contain"
              />
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <DsButton size="sm" onClick={() => logoFileRef.current?.click()}>
              Upload logo
            </DsButton>
            {customLogo && (
              <DsButton size="sm" variant="ghost" onClick={onClearLogo}>
                Use Navigate Wealth logo
              </DsButton>
            )}
          </div>
        </div>
        <Field id="sig-logo-url" label="Or a hosted logo URL">
          <Input
            id="sig-logo-url"
            value={uploaded ? '' : data.logoUrl}
            onChange={(e) => updateField('logoUrl', e.target.value)}
            placeholder={uploaded ? 'Uploaded image in use' : 'https://example.com/logo.png'}
            className="h-9"
          />
        </Field>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="sig-logo-size" className="text-xs">
              Logo height
            </Label>
            <span className="ds-meta tabular-nums">{data.logoSize}px</span>
          </div>
          <input
            id="sig-logo-size"
            type="range"
            min={LOGO_SIZE.min}
            max={LOGO_SIZE.max}
            step={LOGO_SIZE.step}
            value={data.logoSize}
            onChange={(e) => updateField('logoSize', Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer accent-[var(--nw-violet)]"
          />
        </div>
      </Group>

      <Group title="Footer">
        <div className="flex items-start justify-between gap-4 rounded-[var(--nw-r-md)] border border-nw-line px-3 py-2.5">
          <div className="min-w-0">
            <Label htmlFor="sig-fsp" className="text-xs">
              FSP line
            </Label>
            <p className="ds-meta mt-0.5">{FSP_TAGLINE}</p>
          </div>
          <Switch
            id="sig-fsp"
            checked={data.showFspTagline}
            onCheckedChange={(checked) => updateField('showFspTagline', checked)}
            className="mt-0.5"
          />
        </div>
        <Field id="sig-disclaimer" label="Disclaimer">
          <Textarea
            id="sig-disclaimer"
            value={data.disclaimerText}
            onChange={(e) => updateField('disclaimerText', e.target.value)}
            placeholder="Legal disclaimer text"
            rows={4}
            className="text-xs"
          />
        </Field>
      </Group>
    </div>
  );
}
