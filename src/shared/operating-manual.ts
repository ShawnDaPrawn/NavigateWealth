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
