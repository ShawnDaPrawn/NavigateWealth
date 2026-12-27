/**
 * The last line of the client's estate valuation. The assets listed above it
 * are everything the client has a share in, which can be more than what falls
 * in the estate, so the line says what is left out when the two differ.
 */
import { formatCurrency } from '../../../services/fna-api';

interface NetEstateValueRowProps {
  value: number;
  /** Every asset listed at its full value, less every debt. */
  listedTotal: number;
}

export function NetEstateValueRow({ value, listedTotal }: NetEstateValueRowProps) {
  return (
    <div className="flex justify-between items-center gap-4 pt-2 bg-indigo-50 p-4 rounded-lg border border-indigo-200">
      <div>
        <p className="text-sm text-gray-900">
          <strong>Net Estate Value</strong>
        </p>
        {value !== listedTotal && (
          <p className="text-xs text-gray-600">
            This leaves out retirement funds, a co-owner’s share and what a trust or company owns.
            It counts life cover paid to your estate.
          </p>
        )}
      </div>
      <p className="text-2xl text-gray-900">{formatCurrency(value)}</p>
    </div>
  );
}
