/**
 * The beneficiaries section of a policy schedule.
 *
 * A `beneficiary_table` field reads as a table of name, relationship and
 * share (and ID number, when one was captured), with the shares added up when there is more than one. A field still
 * holding free text (an older entry, or a long-text field named
 * "Beneficiaries") shows that text as it was written. A policy whose product
 * records beneficiaries but has none says so, with a way to add them.
 */
import React from 'react';
import { Button } from '../../ui/button';
import {
  formatShare,
  parseBeneficiaries,
  totalShare,
  type BeneficiaryRow,
} from '@/shared/beneficiaries';
import type { SchemaField } from './PolicyTable';
import type { BeneficiaryHeading } from './beneficiaryHeading';

interface PolicyBeneficiariesProps {
  heading: BeneficiaryHeading;
  /** The fields that hold beneficiaries and have a value on this policy. */
  fields: SchemaField[];
  valueOf: (field: SchemaField) => unknown;
  formatFieldValue: (field: SchemaField, value: unknown) => React.ReactNode;
  archived?: boolean;
  onAdd: () => void;
}

function BeneficiaryTable({ rows, label }: { rows: BeneficiaryRow[]; label: string }) {
  const total = totalShare(rows);
  const showTotal = rows.length > 1 && total !== null;
  const off = total !== null && total !== 100;
  const withId = rows.some((row) => !!row.idNumber);
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full text-sm">
        <thead>
          <tr className="text-left">
            <th scope="col" className="ds-lbl py-1.5 pr-3 font-normal">
              Name
            </th>
            {withId && (
              <th scope="col" className="ds-lbl py-1.5 pr-3 font-normal">
                ID number
              </th>
            )}
            <th scope="col" className="ds-lbl py-1.5 pr-3 font-normal">
              Relationship
            </th>
            <th scope="col" className="ds-lbl py-1.5 text-right font-normal">
              Share
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-nw-line-soft align-top">
              <td className="break-words py-1.5 pr-3 font-medium text-nw-ink">{row.name || '–'}</td>
              {withId && (
                <td className="py-1.5 pr-3 tabular-nums text-nw-text-2">{row.idNumber || '–'}</td>
              )}
              <td className="break-words py-1.5 pr-3 text-nw-text-2">{row.relationship || '–'}</td>
              <td className="py-1.5 text-right tabular-nums text-nw-ink">
                {formatShare(row.share) || '–'}
              </td>
            </tr>
          ))}
        </tbody>
        {(showTotal || (rows.length === 1 && off)) && (
          <tfoot>
            <tr className="border-t border-nw-line">
              <td colSpan={withId ? 3 : 2} className="py-1.5 pr-3 text-xs text-nw-text-2">
                {off ? 'Shares do not add up to 100%' : 'Total'}
              </td>
              <td
                className={`py-1.5 text-right font-semibold tabular-nums ${off ? 'text-amber-700' : 'text-nw-ink'}`}
              >
                {formatShare(total)}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function PolicyBeneficiaries({
  heading,
  fields,
  valueOf,
  formatFieldValue,
  archived,
  onAdd,
}: PolicyBeneficiariesProps) {
  return (
    <div>
      <div className="border-b border-nw-line pb-2 pt-2.5">
        <h5 className="text-xs font-semibold text-nw-text-2">{heading.title}</h5>
        {heading.note && <p className="ds-meta mt-0.5">{heading.note}</p>}
      </div>
      {fields.length > 0 ? (
        fields.map((field) => {
          const value = valueOf(field);
          const { rows, text } = parseBeneficiaries(value);
          if (rows.length > 0) {
            return (
              <div key={field.id} className="pt-1">
                <BeneficiaryTable rows={rows} label={heading.title} />
              </div>
            );
          }
          return (
            <p key={field.id} className="whitespace-pre-line break-words pt-2 text-sm text-nw-ink">
              {text || formatFieldValue(field, value)}
            </p>
          );
        })
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-800">
          <span>{heading.empty}</span>
          {!archived && (
            <Button variant="outline" size="sm" onClick={onAdd}>
              {heading.addLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
