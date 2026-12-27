/**
 * The saved templates of the library. `loadError` is set when the list did not
 * load, so the library never says that there are none when it could not look.
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { esignApi } from '../api';
import type { EsignTemplateRecord } from '../types';

export function useTemplateList() {
  const [templates, setTemplates] = useState<EsignTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const result = await esignApi.listTemplates();
      setTemplates(result.templates || []);
      setLoadError(null);
    } catch (err: unknown) {
      console.error('Failed to fetch templates:', err);
      const message = err instanceof Error ? err.message : 'Failed to load templates';
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTemplates();
  }, [fetchTemplates]);

  return { templates, setTemplates, loading, loadError, fetchTemplates };
}
