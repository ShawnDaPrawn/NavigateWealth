/**
 * CommunicationFilters — Search, category, and date-range filter bar.
 * The same filters the inbox has always had; only their size and labels
 * changed (§8.8: 44px targets, a visible border).
 */

import { Search } from 'lucide-react';
import { Input } from '../../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { ALL_CATEGORIES, DATE_RANGE_OPTIONS } from '../constants';
import type { CommunicationFilters as Filters } from '../types';

interface CommunicationFiltersProps {
  filters: Filters;
  onSearchChange: (value: string) => void;
  onCategoryChange: (value: string) => void;
  onDateRangeChange: (value: string) => void;
}

const FIELD = 'min-h-[44px] border rounded border-[#8c8577] bg-white';

export function CommunicationFilters({
  filters,
  onSearchChange,
  onCategoryChange,
  onDateRangeChange,
}: CommunicationFiltersProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search
          aria-hidden="true"
          className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-[#5e6676]"
        />
        <Input
          aria-label="Search messages"
          placeholder="Search communications..."
          value={filters.search}
          onChange={(e) => onSearchChange(e.target.value)}
          className={`${FIELD} pl-10 pr-4`}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select value={filters.category} onValueChange={onCategoryChange}>
          <SelectTrigger aria-label="Category" className={FIELD}>
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {ALL_CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.dateRange} onValueChange={onDateRangeChange}>
          <SelectTrigger aria-label="Date range" className={FIELD}>
            <SelectValue placeholder="All Time" />
          </SelectTrigger>
          <SelectContent>
            {DATE_RANGE_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
