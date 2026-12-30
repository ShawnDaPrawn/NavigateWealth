import React, { useState, useRef } from 'react';

import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { Unlock, Download, RefreshCw, FileText, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';

import { usePdfDecryption } from '../hooks/usePdfDecryption';
import { formatFileSize } from '@/shared/formatting/format';
import { saveFile } from '@/utils/platform/saveFile';
import { pressable } from '@/utils/pressable';

const MAX_MEGABYTES = 50;

/** The PDF Decryptor's page body (Resources › Tools › PDF Decryptor). */
export function PdfDecryptTool() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { processing, unlocked, problem, decryptPdf, reset } = usePdfDecryption();

  const chooseFile = (chosen: File | null) => {
    setFile(chosen);
    reset();
    // The same file can be chosen again after it was taken out.
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen) return;
    // Some devices give a PDF no type.
    if (chosen.type !== 'application/pdf' && !/\.pdf$/i.test(chosen.name)) {
      toast.error('Please upload a valid PDF file');
    } else if (chosen.size > MAX_MEGABYTES * 1024 * 1024) {
      toast.error(`This file is larger than ${MAX_MEGABYTES} MB`);
    } else {
      chooseFile(chosen);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (file && !processing) void decryptPdf(file, password);
  };

  const handleReset = () => {
    chooseFile(null);
    setPassword('');
  };

  return (
    <div className="max-w-xl space-y-6 rounded-xl border border-nw-line bg-white p-6">
      {file && unlocked ? (
        <div className="bg-green-50 border border-green-100 rounded-lg p-6 text-center space-y-4 animate-in fade-in zoom-in-95 duration-200">
          <div className="mx-auto h-12 w-12 bg-green-100 rounded-full flex items-center justify-center">
            <Unlock className="h-6 w-6 text-green-600" />
          </div>
          <div role="status">
            <h3 className="font-medium text-green-900">PDF unlocked successfully</h3>
            <p className="text-sm text-green-700 mt-1">Your document is ready to download.</p>
          </div>

          <Button
            className="w-full bg-green-600 hover:bg-green-700"
            onClick={() => saveFile(unlocked, `unlocked_${file.name}`)}
          >
            <Download className="h-4 w-4 mr-2" /> Download unlocked PDF
          </Button>

          <Button variant="outline" size="sm" onClick={handleReset} className="w-full">
            Decrypt another file
          </Button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label>Upload encrypted PDF</Label>
            {!file ? (
              <div
                className="border-2 border-dashed rounded-lg p-8 text-center hover:bg-muted/50 transition-colors cursor-pointer"
                {...pressable(() => fileInputRef.current?.click())}
              >
                <FileText className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm font-medium">Click to upload PDF</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Max file size: {MAX_MEGABYTES} MB
                </p>
              </div>
            ) : (
              <div className="flex items-center justify-between p-3 border rounded-lg bg-muted/30 overflow-hidden">
                <div className="flex items-center gap-3 overflow-hidden min-w-0">
                  <div className="h-8 w-8 bg-red-100 rounded flex items-center justify-center flex-shrink-0">
                    <FileText className="h-4 w-4 text-red-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate" title={file.name}>
                      {file.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
                  </div>
                </div>
                <Button
                  type="button"
                  aria-label="Remove this file"
                  variant="ghost"
                  size="icon"
                  onClick={() => chooseFile(null)}
                  disabled={processing}
                  className="h-8 w-8 text-muted-foreground hover:text-destructive flex-shrink-0 ml-2"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="pdf-pass">Current password</Label>
            <Input
              id="pdf-pass"
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                reset();
              }}
              disabled={!file}
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? 'pdf-pass-hint pdf-problem' : 'pdf-pass-hint'}
            />
            {problem && (
              <p id="pdf-problem" role="alert" className="text-sm text-red-700">
                {problem}
              </p>
            )}
            <p id="pdf-pass-hint" className="text-xs text-muted-foreground">
              If the file opens without a password but has printing or editing restrictions, leave
              this blank.
            </p>
          </div>

          <div className="bg-amber-50 text-amber-800 text-xs p-3 rounded-md border border-amber-100 flex gap-2">
            <ShieldAlert className="h-4 w-4 flex-shrink-0" />
            <p>This tool removes all password protection and restrictions.</p>
          </div>

          <Button type="submit" className="w-full" disabled={!file || processing}>
            {processing ? (
              <div className="contents">
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Decrypting
              </div>
            ) : (
              <div className="contents">
                <Unlock className="h-4 w-4 mr-2" /> Decrypt PDF
              </div>
            )}
          </Button>
        </form>
      )}
    </div>
  );
}
