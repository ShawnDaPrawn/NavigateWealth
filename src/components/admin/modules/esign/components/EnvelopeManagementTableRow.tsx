/**
 * Shared envelope row for admin Client Management E-Sign tab and client portal history.
 */

import React, { useState } from 'react';
import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/tooltip';
import { TableCell, TableRow } from '../../../../ui/table';
import {
  FileText,
  Eye,
  Download,
  Users,
  Trash2,
  Undo2,
  Loader2,
  Award,
  MoreHorizontal,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import { formatEnvelopeDate, getEnvelopeStatusColor, getEnvelopeStatusLabel } from '../types';
import { calculateSigningProgress } from '../utils/esignHelpers';
import { expiryCell } from '../utils/standing';
import { openEnvelopeCertificate } from '../utils/openEnvelopeFile';
import type { EsignEnvelope } from '../types';

export interface EnvelopeManagementTableRowProps {
  envelope: EsignEnvelope;
  resuming?: boolean;
  /**
   * The client portal's list: view and download only. What else the practice
   * can do, the certificate included, the server keeps to the practice.
   */
  portalReadOnly?: boolean;
  onRowClick: () => void;
  onView: () => void;
  /** Left out where the viewer has no signed copy to download. */
  onDownload?: () => Promise<void>;
  onDelete?: () => void;
  onRecall?: () => void;
}

export function EnvelopeManagementTableRow({
  envelope,
  resuming = false,
  portalReadOnly = false,
  onRowClick,
  onView,
  onDownload,
  onDelete,
  onRecall,
}: EnvelopeManagementTableRowProps) {
  const progress = calculateSigningProgress(envelope);
  const expiry = expiryCell(envelope.status, envelope.expires_at);
  const isDraft = envelope.status === 'draft';
  const isPending = ['sent', 'viewed', 'partially_signed'].includes(envelope.status);
  const isCompleted = envelope.status === 'completed';

  const [downloadLoading, setDownloadLoading] = useState(false);
  const [certLoading, setCertLoading] = useState(false);

  const handleDownloadDocument = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setDownloadLoading(true);
    try {
      await onDownload?.();
    } finally {
      setDownloadLoading(false);
    }
  };

  const handleDownloadCertificate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setCertLoading(true);
    await openEnvelopeCertificate(envelope.id);
    setCertLoading(false);
  };

  return (
    <TableRow
      className="cursor-pointer"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button, a')) return;
        onRowClick();
      }}
    >
      <TableCell className="pl-4">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-md bg-gray-50">
            {resuming ? (
              <Loader2 className="h-4 w-4 animate-spin text-purple-600" />
            ) : (
              <FileText className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0">
            <p className="font-medium text-sm truncate max-w-[220px]">{envelope.title}</p>
            <p className="text-xs text-muted-foreground">
              {formatEnvelopeDate(envelope.created_at)}
            </p>
          </div>
        </div>
      </TableCell>

      <TableCell>
        <Badge
          className={`${getEnvelopeStatusColor(envelope.status)} text-xs font-medium px-2 py-0.5`}
        >
          {getEnvelopeStatusLabel(envelope.status)}
        </Badge>
      </TableCell>

      <TableCell>
        {isDraft ? (
          <span className="text-xs text-muted-foreground">--</span>
        ) : (
          <div className="flex items-center gap-2 min-w-[100px]">
            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progress.isComplete
                    ? 'bg-green-500'
                    : progress.percentComplete > 0
                      ? 'bg-blue-500'
                      : 'bg-gray-300'
                }`}
                style={{ width: `${progress.percentComplete}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground whitespace-nowrap">
              {progress.signedCount}/{progress.totalSigners}
            </span>
          </div>
        )}
      </TableCell>

      <TableCell>
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-3.5 w-3.5" />
          <span>{envelope.totalSigners || progress.totalSigners || 0}</span>
        </div>
      </TableCell>

      <TableCell>
        <span
          className={`text-xs ${
            expiry.tone === 'warning'
              ? 'text-amber-600 font-medium'
              : expiry.tone === 'danger'
                ? 'text-red-600 font-medium'
                : 'text-muted-foreground'
          }`}
        >
          {expiry.label}
        </span>
      </TableCell>

      <TableCell className="text-right pr-4">
        {portalReadOnly ? (
          <div className="flex items-center justify-end gap-1">
            {isCompleted && onDownload && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    onClick={handleDownloadDocument}
                    disabled={downloadLoading}
                    aria-label={`Download signed copy: ${envelope.title}`}
                  >
                    {downloadLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Download signed copy</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={(e) => {
                    e.stopPropagation();
                    onView();
                  }}
                  aria-label={`View details: ${envelope.title}`}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>View details</TooltipContent>
            </Tooltip>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {isDraft ? (
              <Button size="sm" variant="outline" onClick={onRowClick}>
                Continue
              </Button>
            ) : isCompleted ? (
              <Button
                size="sm"
                variant="outline"
                onClick={handleDownloadDocument}
                disabled={downloadLoading}
              >
                {downloadLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Download PDF
              </Button>
            ) : (
              <Button size="sm" variant="outline" onClick={onView}>
                View details
              </Button>
            )}
            {(isCompleted || isPending || isDraft) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label={`More actions: ${envelope.title}`}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {isCompleted && (
                    <>
                      <DropdownMenuItem onClick={onView}>
                        <Eye className="mr-2 h-4 w-4" />
                        View details
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={(e) => void handleDownloadCertificate(e)}
                        disabled={certLoading}
                      >
                        <Award className="mr-2 h-4 w-4" />
                        Download certificate
                      </DropdownMenuItem>
                    </>
                  )}
                  {isPending && (
                    <DropdownMenuItem onClick={onRecall}>
                      <Undo2 className="mr-2 h-4 w-4" />
                      Recall
                    </DropdownMenuItem>
                  )}
                  {isDraft && (
                    <DropdownMenuItem
                      className="text-red-700 focus:text-red-700"
                      onClick={onDelete}
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
