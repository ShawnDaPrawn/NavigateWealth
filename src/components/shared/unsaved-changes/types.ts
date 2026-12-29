export type UnsavedChangesGuardOptions = {
  isDirty: boolean;
  /** Left out where nothing can be saved half way: the question then offers no "Save & Leave". */
  onSave?: () => Promise<boolean>;
  onDiscard?: () => void;
  enabled?: boolean;
  message?: string;
  /**
   * Address parameters that only switch the view inside this page. A change to them is not
   * leaving, so it does not ask. Pass a constant, not a new array on each render.
   */
  ownParams?: readonly string[];
};

export type UnsavedChangesDialogProps = {
  open: boolean;
  message: string;
  isSaving: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSaveAndLeave?: () => void;
};

export type UnsavedChangesRegistryEntry = {
  id: string;
  isDirty: boolean;
  tryAction: (action: () => void) => void;
};

export type UnsavedChangesRegistryContextValue = {
  register: (entry: UnsavedChangesRegistryEntry) => void;
  unregister: (id: string) => void;
  getDirtyEntries: () => UnsavedChangesRegistryEntry[];
  tryLeaveAny: (action: () => void) => boolean;
};
