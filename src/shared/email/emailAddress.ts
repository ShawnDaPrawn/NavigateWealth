const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whether a text has the form of an email address, spaces around it aside. */
export const isEmailAddress = (value: unknown) =>
  typeof value === 'string' && ADDRESS.test(value.trim());
