/** Safe procedure content. No credentials, login instructions from the vault or client records. */
export interface ManualEntry {
  id: string;
  version: number;
  title: string;
  category: string;
  whenToUse: string;
  requirements: string;
  steps: string[];
  stopWhen: string;
  completion: string;
}

export interface ManualInput extends Omit<ManualEntry, 'id' | 'version'> {
  serviceId: string | null;
  agentIds: string[];
  vasco: boolean;
}

export interface ManualRecord extends ManualInput {
  id: string;
  version: number;
  state: 'draft' | 'published' | 'suspended';
  updatedAt: string;
  publishedVersion: number | null;
}

/** Who a procedure reaches besides staff: its system, the agents it names and Vasco. */
export type ManualSharing = Pick<ManualRecord, 'serviceId' | 'agentIds' | 'vasco'>;

/**
 * A procedure in the Agent Hub's list: its newest revision, for editing. When
 * that is a draft over a publication, `live` is what the published version
 * shares, because Vasco and agents read the published version until the
 * draft is published.
 */
export interface LibraryRecord extends ManualRecord {
  live?: ManualSharing;
}

export interface ManualPage {
  items: ManualRecord[];
  more: boolean;
  canManage: boolean;
}

export interface ManualOptions {
  services: { id: string; name: string }[];
  agents: { id: string; name: string; serviceIds: string[] | null }[];
}

/** Pin the version the editor saw. Withdrawn and superseded releases have no readable body. */
export interface TaskSkill {
  id: string;
  skillId: string;
  version: number;
  checklistCreated: boolean;
  linkedAt: string;
  skill: ManualEntry | null;
}

export interface TaskSkillView {
  link: TaskSkill | null;
  canManage: boolean;
  open: boolean;
}

export interface TaskSkillChange {
  createdAt: string;
  expectedId: string | null;
  skillId: string | null;
  version: number | null;
  createChecklist: boolean;
}
