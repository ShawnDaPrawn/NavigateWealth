/**
 * The templates, packets and runs of the packets window.
 *
 * When one list does not load, what is on the screen stays and `loadFailed` says
 * so: a list that did not load used to read "No packets yet".
 */
import { useCallback, useEffect, useState } from 'react';
import { esignApi } from '../api';
import type { EsignTemplateRecord, PacketRecord, PacketRunRecord } from '../types';

export function usePacketLists(open: boolean) {
  const [templates, setTemplates] = useState<EsignTemplateRecord[]>([]);
  const [packets, setPackets] = useState<PacketRecord[]>([]);
  const [runs, setRuns] = useState<PacketRunRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [tplRes, packRes, runRes] = await Promise.all([
        esignApi.listTemplates(),
        esignApi.listPackets(),
        esignApi.listPacketRuns(),
      ]);
      setTemplates(tplRes.templates || []);
      setPackets(packRes.packets || []);
      setRuns(runRes.runs || []);
      setLoadFailed(false);
    } catch (err) {
      console.error('Failed to load the packets:', err);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  return { templates, packets, runs, loading, loadFailed, refresh };
}
