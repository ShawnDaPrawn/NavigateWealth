/**
 * What a Funds or Beneficiaries field does, shown under its row in the
 * structure editor (design PM-Structure): what is captured for each row, what
 * is checked as it is captured, and what the policy shows. It describes the
 * policy form and schedule as they are; nothing here is a setting.
 */
import { Check } from 'lucide-react';

import { FUND_TABLE_TYPE } from '@/shared/funds/holdings';
import { beneficiaryHeading } from '../../../profile-sections/beneficiaryHeading';
import { hasFieldDetails } from '../structureFields';

interface Column {
  title: string;
  items: { label: string; note?: string }[];
}

function fundColumns(): Column[] {
  return [
    {
      title: 'Captured for each fund',
      items: [
        { label: 'The fund, picked from the fund library' },
        { label: 'Value' },
        { label: 'Share of new contributions' },
      ],
    },
    {
      title: 'Checked as it is captured',
      items: [
        { label: 'Shares of new contributions add up to 100%' },
        { label: 'Each fund is found in the fund library' },
      ],
    },
    {
      title: 'Shown on the policy',
      items: [
        { label: 'Each fund’s share of the policy' },
        { label: 'Asset mix, looking through the funds' },
        { label: 'Weighted annual cost' },
      ],
    },
  ];
}

function beneficiaryColumns(categoryId: string): Column[] {
  const heading = beneficiaryHeading({ categoryId });
  const headings = [{ label: heading.title, note: heading.note }];
  if (categoryId === 'risk_planning') {
    headings.push({ label: 'Proceeds paid to', note: 'Business cover' });
  }
  return [
    {
      title: 'Captured for each person',
      items: [{ label: 'Name' }, { label: 'Relationship' }, { label: 'Share' }],
    },
    { title: 'Checked as it is captured', items: [{ label: 'Shares add up to 100%' }] },
    { title: 'Heading on the policy', items: headings },
  ];
}

export function FieldDetails({ type, categoryId }: { type: string; categoryId: string }) {
  if (!hasFieldDetails(type)) return null;
  const columns = type === FUND_TABLE_TYPE ? fundColumns() : beneficiaryColumns(categoryId);
  return (
    <div className="grid gap-4 rounded-md border border-nw-line bg-white px-4 py-3.5 md:grid-cols-3">
      {columns.map((column) => (
        <div key={column.title} className="min-w-0">
          <h4 className="mb-2 text-[12px] font-medium text-nw-text-2">{column.title}</h4>
          <ul className="space-y-1.5">
            {column.items.map((item) => (
              <li key={item.label} className="flex gap-2 text-[13px] text-nw-ink">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-nw-text-3" aria-hidden="true" />
                <span className="min-w-0">
                  {item.label}
                  {item.note && <span className="ds-meta block">{item.note}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
