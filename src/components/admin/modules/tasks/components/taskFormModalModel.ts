/** Attachment returned by the task upload service. */
export interface Attachment {
  id: string;
  name: string;
  url: string;
  size: number;
  type: string;
  uploadedAt: string;
  /** Who added it, a person or an agent. Not known for files added before December 2026. */
  uploadedBy?: string;
}
