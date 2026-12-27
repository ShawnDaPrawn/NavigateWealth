/** Shown for a record that names an uploaded file the server never received. */
export const FILE_NOT_STORED = 'The file was not stored. Upload it again.';

/**
 * Whether a profile file is in storage. Until 2026-12 the admin profile kept a
 * link into the browser that picked the file (`blob:`), or only its name.
 */
export const isStoredFile = (path: unknown): boolean =>
  typeof path === 'string' && path !== '' && !/^(blob|data):/.test(path);
