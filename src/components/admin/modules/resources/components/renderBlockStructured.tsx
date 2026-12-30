/**
 * Comb inputs, bank details, beneficiary tables, witness signatures, address blocks, spacers, images.
 * One slice of the printed-form block renderers behind renderBlock.tsx, drawn
 * on the form's grid (`formSheetParts.tsx`).
 */
import { cn } from '../../../../ui/utils';
import {
  CombInputData,
  BankDetailsData,
  BeneficiaryTableData,
  WitnessSignatureData,
  AddressBlockData,
  SpacerData,
  ImageData,
} from '../builder/types';
import type { ResolveFunction } from './renderBlockShared';
import { SheetGrid, TickOptions, type RenderOptions, type SheetCell } from './formSheetParts';
import { answerFor } from './formSheetValues';

const firstOf = (
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  ...keys: string[]
) => keys.map((key) => resolveNestedKey(formData, key)).find((v) => v !== undefined && v !== '');

/** One box a character: an ID, account or tax number. */
export function renderCombInput(
  data: CombInputData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  options?: RenderOptions,
) {
  const bound = data.key ? resolveNestedKey(formData, data.key) : undefined;
  const value = String(
    typeof bound === 'string' || typeof bound === 'number' ? bound : data.value || '',
  );
  // A number longer than its boxes gets more of them: cut short it would be a wrong one.
  const count = Math.max(data.charCount || 13, value.length);
  const chip = !value && options?.design ? answerFor(undefined, data.key, options) : null;
  return (
    <SheetGrid
      rows={[
        [
          { kind: 'label', content: data.label || 'Identity number' },
          {
            kind: 'answer',
            span: 3,
            content: (
              <span style={{ display: 'flex', alignItems: 'center', gap: '2mm', flexWrap: 'wrap' }}>
                <span className="nwf-comb">
                  {Array.from({ length: count }, (_, i) => (
                    <span key={i}>{value[i] ?? ''}</span>
                  ))}
                </span>
                {chip}
              </span>
            ),
          },
        ],
      ]}
    />
  );
}

export function renderBankDetails(
  data: BankDetailsData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
) {
  const stored = (field: string) =>
    firstOf(formData, resolveNestedKey, `banking.${field}`, `bank.${field}`);
  const value = (field: string) => answerFor(stored(field), undefined);
  const type = String(stored('accountType') ?? '');
  // "Cheque or current" ticks Current; a kind without a box of its own gets one.
  const isType = (option: string) => type.toLowerCase().includes(option.toLowerCase());
  const types = ['Current', 'Savings'];
  if (type && !types.some(isType)) types.push(type);
  return (
    <div>
      <div className="nwf-bar is-quiet">
        <h2>{data.title || 'Banking details'}</h2>
      </div>
      <SheetGrid
        rows={[
          [
            { kind: 'label', content: 'Account holder' },
            { kind: 'answer', content: value('accountHolderName') },
            { kind: 'label', content: 'Bank' },
            { kind: 'answer', content: value('bankName') },
          ],
          [
            { kind: 'label', content: 'Account number' },
            { kind: 'answer', content: value('accountNumber') },
            { kind: 'label', content: 'Branch code' },
            { kind: 'answer', content: value('branchCode') },
          ],
          [
            { kind: 'label', content: 'Account type' },
            { kind: 'answer', span: 3, content: <TickOptions options={types} isTicked={isType} /> },
          ],
          ...(data.showAuthorization
            ? [
                [
                  {
                    kind: 'answer',
                    span: 4,
                    content: (
                      <span className="nwf-fine">
                        I/We hereby authorise the Financial Services Provider to deduct the agreed
                        amount from my/our bank account. This authority may be cancelled by me/us by
                        giving thirty days notice in writing.
                      </span>
                    ),
                  },
                ] satisfies SheetCell[],
              ]
            : []),
        ]}
      />
    </div>
  );
}

export function renderBeneficiaryTable(data: BeneficiaryTableData) {
  const rows = data.rowCount || 3;
  return (
    <table className="nwf-grid">
      <colgroup>
        <col style={{ width: '42%' }} />
        <col style={{ width: '24%' }} />
        <col style={{ width: '20%' }} />
        <col style={{ width: '14%' }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Surname &amp; Initials</th>
          <th scope="col">ID Number</th>
          <th scope="col">Relationship</th>
          <th scope="col" className="nwf-num">
            Share %
          </th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, i) => (
          <tr key={i}>
            <td />
            <td />
            <td />
            <td />
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={3}>
            Total Share
          </th>
          <td className="nwf-num">100%</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Where and when it was signed, the signature, and the witnesses when asked for. */
export function renderWitnessSignature(data: WitnessSignatureData) {
  const rows: SheetCell[][] = [
    [
      { kind: 'label', content: 'Signed at' },
      { kind: 'answer' },
      { kind: 'label', content: 'On' },
      { kind: 'answer' },
    ],
    [
      { kind: 'label', content: data.mainLabel || 'Signature of Client' },
      { kind: 'answer', span: 3, className: 'nwf-tall' },
    ],
  ];
  if (data.showWitnesses) {
    rows.push([
      { kind: 'label', content: 'Witness 1' },
      { kind: 'answer', className: 'nwf-tall' },
      { kind: 'label', content: 'Witness 2' },
      { kind: 'answer', className: 'nwf-tall' },
    ]);
  }
  return <SheetGrid rows={rows} />;
}

/** The physical address, and the postal address unless it is the same. */
const SAME_AS_PHYSICAL = 'Same as Physical';

export function renderAddressBlock(
  _data: AddressBlockData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
) {
  const stored = (key: string) => firstOf(formData, resolveNestedKey, key);
  const value = (key: string) => answerFor(stored(key), undefined);
  const town = new Set([stored('address.physicalSuburb'), stored('address.physicalCity')]);
  // `clientRecord.ts` gives these words for a client whose post goes home.
  const isSame = (option: string) => option === stored('address.postal');
  return (
    <SheetGrid
      rows={[
        [
          { kind: 'label', content: 'Unit / Complex' },
          { kind: 'answer', content: value('address.physicalLine2') },
          { kind: 'label', content: 'Street Name & Number' },
          { kind: 'answer', content: value('address.physicalLine1') },
        ],
        [
          { kind: 'label', content: 'Suburb / City' },
          { kind: 'answer', content: [...town].filter(Boolean).join(', ') },
          { kind: 'label', content: 'Code' },
          { kind: 'answer', content: value('address.physicalCode') },
        ],
        [
          { kind: 'label', content: 'Postal Address' },
          {
            kind: 'answer',
            content: <TickOptions options={[SAME_AS_PHYSICAL]} isTicked={isSame} />,
          },
          { kind: 'label', content: 'Box / Street' },
          { kind: 'answer', content: isSame(SAME_AS_PHYSICAL) ? null : value('address.postal') },
        ],
        [
          { kind: 'label', content: 'City / Post Office' },
          { kind: 'answer', content: value('address.postalCity') },
          { kind: 'label', content: 'Code' },
          { kind: 'answer', content: value('address.postalCode') },
        ],
      ]}
    />
  );
}

export function renderSpacer(data: SpacerData) {
  const height = data.height || '10mm';
  return (
    <div style={{ height, display: 'flex', alignItems: 'center' }}>
      {data.showLine && <div style={{ width: '100%', borderBottom: '1px solid #9c9486' }} />}
    </div>
  );
}

/**
 * Matches: ImageBlock.tsx (registered as 'image_asset')
 * FIX: Uses data.src (not data.url), data.width (not data.maxWidth),
 * data.align, data.caption
 */
export function renderImageAsset(data: ImageData) {
  return (
    <div
      className={cn(
        'w-full flex mb-2',
        data.align === 'center'
          ? 'justify-center'
          : data.align === 'right'
            ? 'justify-end'
            : 'justify-start',
      )}
    >
      <div className="flex flex-col gap-1">
        {data.src ? (
          <img
            src={data.src}
            alt="Form Asset"
            style={{
              width: data.width || '100%',
              maxHeight: '100mm',
              objectFit: 'contain',
            }}
          />
        ) : (
          <div className="border-2 border-dashed border-gray-300 rounded p-8 text-center text-gray-400">
            Image placeholder
          </div>
        )}
        {data.caption && (
          <div className="text-[8px] text-gray-500 italic text-center">{data.caption}</div>
        )}
      </div>
    </div>
  );
}

/**
 * Matches: RepeaterBlock.tsx
 * FIX: Renders table-style header + data rows (matching registry layout)
 * Added: actual data iteration from formData when available
 */
