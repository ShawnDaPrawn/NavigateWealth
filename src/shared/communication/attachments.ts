/** For all the files on one message. Mail providers refuse much more, and so do many inboxes. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export const ATTACHMENTS_TOO_LARGE =
  'Attachments can be 10 MB in total. Remove one or use a smaller file.';
