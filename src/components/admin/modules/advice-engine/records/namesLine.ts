/** The people a record is for, in one line. */
export const namesLine = (names: readonly string[]) =>
  names.filter(Boolean).join(' and ') || 'Client';
