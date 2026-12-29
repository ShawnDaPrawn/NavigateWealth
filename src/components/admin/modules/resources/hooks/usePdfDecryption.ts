/** Unlocks a PDF on the person's own device: the file and its password go nowhere. */
import { useState } from 'react';
import type { LockProblem } from '@/utils/pdf/unlockPdf';

const PROBLEMS: Record<LockProblem, string> = {
  'needs-password': 'This file does not open without its password. Enter it above.',
  'wrong-password': 'This password does not open the file.',
  'not-locked': 'This file has no password and no restrictions.',
  'other-lock':
    'This file is protected with a certificate instead of a password, so it cannot be unlocked here.',
  unreadable: 'This file is damaged, or it is not a PDF.',
};

const problemIn = (error: unknown): string =>
  PROBLEMS[(error as { problem?: LockProblem }).problem as LockProblem] ??
  'The file could not be unlocked. Try again.';

export function usePdfDecryption() {
  const [processing, setProcessing] = useState(false);
  const [unlocked, setUnlocked] = useState<Blob | null>(null);
  /** Why the last try gave no unlocked copy. It stays until something changes. */
  const [problem, setProblem] = useState<string | null>(null);

  const decryptPdf = async (file: File, password: string) => {
    setProcessing(true);
    setProblem(null);
    try {
      const { unlockPdf } = await import('@/utils/pdf/unlockPdf');
      const copy = await unlockPdf(new Uint8Array(await file.arrayBuffer()), password);
      setUnlocked(new Blob([copy as BlobPart], { type: 'application/pdf' }));
    } catch (error) {
      setProblem(problemIn(error));
    } finally {
      setProcessing(false);
    }
  };

  const reset = () => {
    setUnlocked(null);
    setProblem(null);
  };

  return { processing, unlocked, problem, decryptPdf, reset };
}
