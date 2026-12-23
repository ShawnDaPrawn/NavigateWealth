import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../ui/dialog';
import { Button } from '../../../../ui/button';
import { Label } from '../../../../ui/label';
import { Input } from '../../../../ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { Play, Calendar, X } from 'lucide-react';
import { saDayPlus, saToday } from '../../../../../shared/compliance/calendar';
import { Report } from '../types';

/**
 * Pre-set date range quick-select options.
 * Value is the inclusive count of calendar days, ending today.
 */
const DATE_PRESETS: Array<{ label: string; days: number }> = [
  { label: 'Last 7 days', days: 7 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 90 days', days: 90 },
  { label: 'Last 365 days', days: 365 },
];

interface ReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  report: Report | null;
  onRun: (report: Report) => void;
  /** Saved custom reports only: delete it (the caller confirms). */
  onDelete?: (report: Report) => void;
}

export function ReportDialog({ open, onOpenChange, report, onRun, onDelete }: ReportDialogProps) {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Reset dates when dialog opens with a new report
  useEffect(() => {
    if (open) {
      setStartDate('');
      setEndDate('');
    }
  }, [open, report?.id]);

  if (!report) return null;

  const source = report.dataSource ?? report.id;
  const dated = source === 'applications-pipeline' || source === 'fna-completion';
  const applyPreset = (days: number) => {
    const now = new Date();
    setStartDate(saDayPlus(1 - days, now));
    setEndDate(saToday(now));
  };

  /**
   * Clear date range filters.
   */
  const clearDates = () => {
    setStartDate('');
    setEndDate('');
  };

  /**
   * Build a report object with the selected date range merged into parameters
   * and trigger execution.
   */
  const handleRun = () => {
    const params: Record<string, unknown> = { ...report.parameters };
    delete params.startDate;
    delete params.endDate;
    if (dated && startDate) params.startDate = startDate;
    if (dated && endDate) params.endDate = endDate;

    const updatedReport: Report = {
      ...report,
      parameters: params,
    };

    onRun(updatedReport);
    onOpenChange(false);
  };

  const hasDateFilter = startDate !== '' || endDate !== '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{report.name}</DialogTitle>
          <DialogDescription>{report.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Export Format */}
          <div>
            <Label>Export format</Label>
            <Select defaultValue="xlsx" disabled>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="xlsx">Excel (XLSX)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground mt-1">
              Currently only Excel format is supported.
            </p>
          </div>

          {dated ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                  Date range (optional)
                </Label>
                {hasDateFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                    onClick={clearDates}
                  >
                    <X className="h-3 w-3 mr-1" />
                    Clear
                  </Button>
                )}
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1.5">
                {DATE_PRESETS.map((preset) => (
                  <Button
                    key={preset.days}
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => applyPreset(preset.days)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>

              {/* Custom Date Range */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs text-muted-foreground">From</Label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setStartDate(e.target.value)
                    }
                    max={endDate || undefined}
                    className="text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs text-muted-foreground">To</Label>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setEndDate(e.target.value)
                    }
                    min={startDate || undefined}
                    className="text-sm"
                  />
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                {hasDateFilter
                  ? 'Only dated records within this range will be included.'
                  : 'Leave empty to export all records regardless of date.'}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              This report is a current snapshot. It includes all matching records, regardless of
              date.
            </p>
          )}
        </div>

        <DialogFooter>
          {report?.custom && onDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-red-700 hover:bg-red-50 hover:text-red-800"
              onClick={() => onDelete(report)}
            >
              Delete report
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleRun}
            disabled={Boolean(dated && startDate && endDate && startDate > endDate)}
          >
            <Play className="mr-2 h-4 w-4" />
            Run report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
