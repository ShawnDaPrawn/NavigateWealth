import { useRef, useState } from 'react';
import {
  Copy,
  Download,
  Globe,
  ImageDown,
  Mail,
  MapPin,
  Phone,
  QrCode,
  Share2,
  Smartphone,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { DsButton } from '@/components/admin/layout/page';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from '@/components/ui/dialog';
import { COMPANY } from '@/config/companyFacts';
import { BRAND_ICON, BRAND_LOGO, BRAND_LOGO_ALT } from '@/shared/brand/brandLogo';
import { copyToClipboard } from '@/utils/clipboard';
import { isNativeApp } from '@/utils/platform/nativeApp';
import { saveFile } from '@/utils/platform/saveFile';
import { contactShareData, shareContact } from '@/utils/platform/shareContact';
import { cardImage } from './cardImage';
import type { buildCard, CardKind, Contact } from './contact';

interface Props {
  card: ReturnType<typeof buildCard>;
  kind: CardKind;
  contact: Contact;
}

export function ShareCard({ card, kind, contact }: Props) {
  const qr = useRef<SVGSVGElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const { name, text, vcf, filename } = card;
  const title = kind === 'staff' ? contact.title.trim() : '';
  const file = vcf ? new File([vcf], filename, { type: 'text/vcard' }) : null;
  const data = file && contactShareData(file, text);
  const native = isNativeApp();
  // Cap density on small screens and never silently shorten the contact.
  const showQr = !!vcf && new TextEncoder().encode(vcf).length <= 700;

  async function run(action: () => Promise<void> | void, message: string) {
    setFailure('');
    try {
      await action();
    } catch {
      setFailure(message);
    }
  }

  async function saveImage() {
    const code = qr.current;
    if (!code || busy) return;
    setBusy(true);
    await run(async () => {
      const png =
        kind === 'staff'
          ? await cardImage(code, name, title)
          : await cardImage(
              code,
              contact.phone.trim() || contact.mobile.trim(),
              contact.email.trim(),
            );
      saveFile(png, filename.replace(/\.vcf$/, '.png'));
    }, 'Could not save the image. Open the QR code and take a screenshot instead.');
    setBusy(false);
  }

  return (
    <section
      className="order-first grid min-w-0 gap-3 @3xl:order-last"
      aria-label="Card preview and sharing"
    >
      <div className="relative isolate overflow-hidden rounded-lg bg-nw-ink p-5 text-white shadow-sm @lg:p-6">
        <img
          src={BRAND_ICON.svg.dark}
          alt=""
          className="pointer-events-none absolute -top-16 -right-12 -z-10 w-64 opacity-10"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <img src={BRAND_LOGO.svg.dark} alt={BRAND_LOGO_ALT} className="w-48 max-w-full" />
          <span className="text-xs font-medium tracking-wide text-white/80">
            FSP {COMPANY.fspNumber}
          </span>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-5 border-t border-white/20 pt-5">
          <div className="min-w-0 flex-1 basis-44 [overflow-wrap:anywhere]">
            {kind === 'staff' && (
              <p className="text-2xl font-semibold tracking-tight">{name || 'Staff member'}</p>
            )}
            {title && <p className="mt-1 text-base text-white/85">{title}</p>}
            <ul className="grid gap-2 text-base text-white/90 first:mt-0 mt-4">
              {(
                [
                  [Smartphone, contact.mobile],
                  [Phone, contact.phone],
                  [Mail, contact.email],
                  [Globe, contact.website.replace(/^https:\/\//i, '')],
                  [MapPin, contact.includeAddress ? COMPANY.addressOneLine : ''],
                ] as const
              ).map(
                ([Icon, value], i) =>
                  value.trim() && (
                    <li className="flex gap-2" key={i}>
                      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <span>{value}</span>
                    </li>
                  ),
              )}
            </ul>
          </div>
          {showQr && (
            <QRCodeSVG
              ref={qr}
              value={vcf}
              size={1024}
              marginSize={4}
              level="M"
              role="img"
              title={'Contact QR code for ' + name}
              style={{ visibility: open ? 'hidden' : undefined }}
              className="mx-auto hidden h-auto w-52 max-w-full rounded @lg:block"
            />
          )}
        </div>
      </div>
      {showQr ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <DsButton variant="primary" className="justify-center">
              <QrCode aria-hidden />
              Show QR code
            </DsButton>
          </DialogTrigger>
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-auto text-center max-sm:px-2">
            <img
              src={BRAND_LOGO.svg.light}
              alt={BRAND_LOGO_ALT}
              className="mx-auto w-48 max-w-[80%]"
            />
            <DialogTitle className={kind === 'staff' ? '[overflow-wrap:anywhere]' : 'sr-only'}>
              {name}
            </DialogTitle>
            <QRCodeSVG
              value={vcf}
              size={640}
              level="M"
              marginSize={4}
              role="img"
              title={'Contact QR code for ' + name}
              className="mx-auto h-auto w-full max-w-[65dvh]"
            />
            <DialogDescription>Scan with your camera to save this contact.</DialogDescription>
          </DialogContent>
        </Dialog>
      ) : (
        <p role="status" className="text-sm text-nw-text-2">
          {file
            ? 'Too much detail for a clear QR code. Shorten optional fields or share the contact directly.'
            : 'Complete the highlighted details to share this card.'}
        </p>
      )}
      {file && (
        <div className="flex flex-wrap gap-2">
          {data && (
            <DsButton
              className="grow justify-center"
              onClick={() =>
                run(() => shareContact(data), 'Sharing is unavailable. Copy the details instead.')
              }
            >
              <Share2 aria-hidden />
              {data.files ? 'Share contact' : 'Share as text'}
            </DsButton>
          )}
          {!native && (
            <DsButton
              className="grow justify-center"
              onClick={() =>
                run(
                  () => saveFile(file, filename),
                  'Could not download this file. Try copying the details.',
                )
              }
            >
              <Download aria-hidden />
              Download .vcf
            </DsButton>
          )}
          {!native && showQr && (
            <DsButton className="grow justify-center" disabled={busy} onClick={saveImage}>
              <ImageDown aria-hidden />
              {busy ? 'Saving image' : 'Save card image'}
            </DsButton>
          )}
          <DsButton
            className="grow justify-center"
            onClick={() =>
              run(async () => {
                await copyToClipboard(text);
                toast.success('Contact details copied');
              }, 'Could not copy the details. Allow clipboard access and try again.')
            }
          >
            <Copy aria-hidden />
            Copy details
          </DsButton>
        </div>
      )}
      {failure && (
        <p role="alert" className="text-sm text-destructive">
          {failure}
        </p>
      )}
      <p className="text-sm text-nw-text-3">
        {native
          ? 'Take a screenshot of the QR code to keep it offline.'
          : 'Save the card image to show your QR code offline.'}{' '}
        Edits last until you leave this tool. Saved copies won’t update.
      </p>
    </section>
  );
}
