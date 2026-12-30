import { toast } from 'sonner';
import { copyToClipboard } from '@/utils/clipboard';

/**
 * Copies a text for a button, and says whether it worked. A browser can refuse,
 * so "Copied" is said, and a tick shown, only once the text is on the clipboard.
 */
export async function copyAndSay(text: string, copied = 'Copied to clipboard'): Promise<boolean> {
  try {
    await copyToClipboard(text);
  } catch {
    toast.error('Could not copy. Please try again.');
    return false;
  }
  toast.success(copied);
  return true;
}
