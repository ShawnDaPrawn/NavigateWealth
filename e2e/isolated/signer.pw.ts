import type { Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { test, expect } from './fixture';
import { APP } from './origins';
import { interceptPost } from './post';

const token = 'isolated-signing-invitation';
const session = {
  envelope_id: 'envelope-1',
  envelope_title: 'Example agreement',
  envelope_status: 'sent',
  signer_id: 'signer-1',
  signer_name: 'Cedar Example',
  signer_email: 'cedar@example.invalid',
  signer_status: 'viewed',
  otp_required: false,
  otp_verified: true,
  is_turn: true,
  missing_factors: [],
  challenge_required: false,
  document_url: APP + '/agreement.pdf',
  page_count: 1,
  fields: [
    {
      id: 'signature-1',
      signer_id: 'signer-1',
      type: 'signature',
      page: 1,
      x: 12,
      y: 35,
      width: 200,
      height: 50,
      required: true,
    },
  ],
};

async function serveTheDocument(page: Page) {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]).drawText(session.envelope_title, { x: 60, y: 760 });
  const body = Buffer.from(await pdf.save());
  await page.route(session.document_url, (route) =>
    route.fulfill({ contentType: 'application/pdf', body }),
  );
}

test('signing a document requires explicit consent and submits the adopted signature once', async ({
  page,
}) => {
  await serveTheDocument(page);
  await interceptPost(page, '/esign/signer/validate', (request) => {
    expect(request).toEqual({ access_token: token });
    return { status: 200, json: session };
  });
  // Adoption also attempts to save the signature for future envelopes.
  // Failure of that optional write must not prevent signing this document.
  let adopted: unknown;
  await interceptPost(page, '/esign/signer/saved-signature', (request) => {
    expect(request).toMatchObject({ access_token: token, initials: null });
    adopted = request.signature;
    return { status: 503, json: { error: 'Profile storage unavailable.' } };
  });
  const submissions: unknown[] = [];
  await interceptPost(page, '/esign/signer/submit', (request) => {
    submissions.push(request);
    return { status: 200, json: { success: true } };
  });

  await page.goto('/sign?token=' + token);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Type' }).click();
  await expect(dialog.getByRole('textbox')).toHaveValue(session.signer_name);
  await dialog.getByRole('button', { name: /^adopt signature$/i }).click();
  await page.getByRole('button', { name: 'Finish', exact: true }).click();

  const confirm = dialog.getByRole('button', { name: 'Submit signature' });
  await expect(confirm).toBeDisabled();
  expect(submissions).toEqual([]);
  await dialog.getByRole('checkbox', { name: /I have read and agree/ }).check();
  await confirm.click();
  await expect(page.getByRole('heading', { name: 'Document Signed Successfully' })).toBeVisible();
  await expect(page.getByText(session.envelope_title, { exact: true })).toBeVisible();
  await expect(page.getByText(session.signer_name, { exact: true })).toBeVisible();
  expect(adopted).toMatch(/^data:image\/png;base64,iVBOR/);
  expect(submissions).toEqual([
    {
      access_token: token,
      signature_data: [{ field_id: 'signature-1', type: 'signature', value: adopted }],
      field_values: [{ field_id: 'signature-1', value: adopted }],
    },
  ]);
});

/** A photo 60 wide and 20 high, with a phone's note: "turn me a quarter to the right". */
async function photoStoredSideways(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 20 });
    canvas.getContext('2d')!.fillRect(0, 0, 60, 20);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  });
  const jpeg = Buffer.from(base64, 'base64');
  // One Exif entry: tag 0x0112 (orientation), a single short, value 6.
  const tiff = '4d4d002a00000008' + '0001' + '0112' + '0003' + '00000001' + '00060000' + '00000000';
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from(tiff, 'hex')]);
  const size = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), size, exif, jpeg.subarray(2)]);
}

test('a photo of a signature is stored the right way up', async ({ page }) => {
  await serveTheDocument(page);
  await interceptPost(page, '/esign/signer/validate', () => ({ status: 200, json: session }));
  let adopted = '';
  await interceptPost(page, '/esign/signer/saved-signature', (request) => {
    adopted = String(request.signature);
    return { status: 200, json: { success: true } };
  });

  await page.goto('/sign?token=' + token);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('tab', { name: 'Upload' }).click();
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'signature.jpg',
    mimeType: 'image/jpeg',
    buffer: await photoStoredSideways(page),
  });
  await expect(dialog.getByAltText('Uploaded signature')).toBeVisible();
  await dialog.getByRole('button', { name: /^adopt signature$/i }).click();

  await expect.poll(() => adopted).toMatch(/^data:image\/jpeg;base64,/);
  // As the signed document reads it: the picture itself, without the note.
  const { width, height } = await (await PDFDocument.create()).embedJpg(adopted);
  expect({ width, height }).toEqual({ width: 20, height: 60 });
});

// The link leaves the address bar at once. A phone loads the tab again when it
// was left to read the code in the mailbox, and the page then called the link
// expired.
test('a tab that is loaded again opens the document again, and says so once it is signed', async ({
  page,
}) => {
  await serveTheDocument(page);
  const asked: unknown[] = [];
  let answer: object = session;
  await interceptPost(page, '/esign/signer/validate', (request) => {
    asked.push(request);
    return { status: 200, json: answer };
  });
  const start = page.getByRole('button', { name: 'Start', exact: true });

  await page.goto('/sign?token=' + token);
  await expect(start).toBeEnabled();
  expect(page.url()).toBe(APP + '/sign');
  await page.reload();
  await expect(start).toBeEnabled();

  answer = { ...session, signer_status: 'signed', fields: undefined, document_url: undefined };
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You have already signed' })).toBeVisible();
  expect(asked).toEqual([1, 2, 3].map(() => ({ access_token: token })));
});

test('an expired invitation never opens the document', async ({ page }) => {
  await interceptPost(page, '/esign/signer/validate', () => ({
    status: 410,
    json: { error: 'This invitation has expired.' },
  }));
  await page.goto('/sign?token=expired');
  await expect(page.getByText('This invitation has expired.')).toBeVisible();
  await expect(page.getByRole('main', { name: 'Document' })).toHaveCount(0);
});
