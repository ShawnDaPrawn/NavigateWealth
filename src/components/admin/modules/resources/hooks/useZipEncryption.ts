import { useState } from 'react';
import { toast } from 'sonner';
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';

export interface FileItem {
  id: string;
  name: string;
  file: File;
  subcategory: string;
  size: number;
}

export type EncryptionMethod = 'individual' | 'folder';

/** A name for a file or a folder that every computer can unpack: Windows allows the least. */
export function plainName(name: string): string {
  return name
    .replace(/["*?<>\p{Cc}]/gu, '')
    .replace(/[\\/:|]/g, '-')
    .trim()
    .replace(/[. ]+$/, '');
}

/** Where each file stands in the archive. The second "ID.pdf" of a folder is "ID (2).pdf". */
function pathsOf(files: FileItem[]): string[] {
  // Without capitals: Windows takes "ID.pdf" and "id.PDF" for one file.
  const taken = new Set<string>();
  return files.map((file) => {
    const folder = plainName(file.subcategory);
    const name = plainName(file.name) || 'File';
    const dot = name.lastIndexOf('.');
    const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let path = '';
    for (let copy = 1; !path || taken.has(path.toLowerCase()); copy++) {
      path = `${folder && `${folder}/`}${stem}${copy > 1 ? ` (${copy})` : ''}${ending}`;
    }
    taken.add(path.toLowerCase());
    return path;
  });
}

interface UseZipEncryptionResult {
  processing: boolean;
  progress: number;
  currentAction: string;
  zipUrl: string | null;
  generateZip: (
    files: FileItem[],
    password: string,
    filename: string,
    method: EncryptionMethod,
  ) => Promise<void>;
  reset: () => void;
}

export function useZipEncryption(): UseZipEncryptionResult {
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentAction, setCurrentAction] = useState('');
  const [zipUrl, setZipUrl] = useState<string | null>(null);

  const generateZip = async (
    files: FileItem[],
    password: string,
    filename: string,
    method: EncryptionMethod,
  ) => {
    if (files.length === 0) {
      toast.error('Please add at least one document');
      return;
    }
    if (!password || password.length < 4) {
      toast.error('Please enter a password (min 4 characters)');
      return;
    }
    if (!plainName(filename)) {
      toast.error('Please enter a filename for the zip');
      return;
    }

    setProcessing(true);
    setZipUrl(null);
    setProgress(0);
    setCurrentAction('Initializing...');

    try {
      if (method === 'individual') {
        await generateIndividualEncryptionZip(files, password);
      } else {
        await generateFolderEncryptionZip(files, password, filename);
      }
    } catch (error: unknown) {
      console.error('Zip generation error:', error);
      toast.error('The archive could not be made. Add the files again and try once more.');
    } finally {
      setProcessing(false);
    }
  };

  const generateIndividualEncryptionZip = async (files: FileItem[], password: string) => {
    const blobWriter = new BlobWriter('application/zip');
    const zipWriter = new ZipWriter(blobWriter, { bufferedWrite: true, useWebWorkers: false });
    const totalFiles = files.length;
    const paths = pathsOf(files);

    for (let i = 0; i < totalFiles; i++) {
      const item = files[i];
      setCurrentAction(`Compressing ${item.name}...`);

      await zipWriter.add(paths[i], new BlobReader(item.file), {
        password: password,
        level: 5,
        zipCrypto: true,
      });

      setProgress(Math.round(((i + 1) / totalFiles) * 90));
    }

    setCurrentAction('Finalizing archive...');
    await zipWriter.close();
    const blob = await blobWriter.getData();
    const url = URL.createObjectURL(blob);
    setZipUrl(url);
    setProgress(100);
    setCurrentAction('Done!');
    toast.success('Encrypted Zip generated successfully');
  };

  const generateFolderEncryptionZip = async (
    files: FileItem[],
    password: string,
    zipFilename: string,
  ) => {
    // Step 1: Create Inner Unencrypted Zip
    setCurrentAction('Creating internal archive structure...');
    const innerBlobWriter = new BlobWriter('application/zip');
    const innerZipWriter = new ZipWriter(innerBlobWriter, {
      bufferedWrite: true,
      useWebWorkers: false,
    });

    const totalFiles = files.length;
    const paths = pathsOf(files);

    for (let i = 0; i < totalFiles; i++) {
      await innerZipWriter.add(paths[i], new BlobReader(files[i].file), {
        level: 0, // No compression for inner zip to speed up, outer zip will compress
      });

      setProgress(Math.round(((i + 1) / totalFiles) * 40));
    }

    await innerZipWriter.close();
    const innerBlob = await innerBlobWriter.getData();

    // Step 2: Create Outer Encrypted Zip containing the Inner Zip
    setCurrentAction('Encrypting master archive...');
    const outerBlobWriter = new BlobWriter('application/zip');
    const outerZipWriter = new ZipWriter(outerBlobWriter, {
      bufferedWrite: true,
      useWebWorkers: false,
    });

    const innerFilename = `${plainName(zipFilename)}_content.zip`;

    await outerZipWriter.add(innerFilename, new BlobReader(innerBlob), {
      password: password,
      level: 5,
      zipCrypto: true,
    });

    setProgress(90);
    setCurrentAction('Finalizing secure package...');

    await outerZipWriter.close();
    const outerBlob = await outerBlobWriter.getData();
    const url = URL.createObjectURL(outerBlob);

    setZipUrl(url);
    setProgress(100);
    setCurrentAction('Done!');
    toast.success('Secure Folder Archive generated successfully');
  };

  const reset = () => {
    if (zipUrl) {
      URL.revokeObjectURL(zipUrl);
    }
    setZipUrl(null);
    setProgress(0);
    setCurrentAction('');
    setProcessing(false);
  };

  return {
    processing,
    progress,
    currentAction,
    zipUrl,
    generateZip,
    reset,
  };
}
