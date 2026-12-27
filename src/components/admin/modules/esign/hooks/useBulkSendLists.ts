/**
 * What the bulk send window chooses from: templates, client groups and clients.
 *
 * A list that did not load is named, so the window never offers an empty one as
 * if there were nothing to choose.
 */
import { useEffect, useState } from 'react';
import { communicationApi } from '../../communication';
import type { Client, ClientGroup } from '../../communication';
import { esignApi } from '../api';
import type { EsignTemplateRecord } from '../types';

export function useBulkSendLists(open: boolean, initialTemplate?: EsignTemplateRecord | null) {
  const [templates, setTemplates] = useState<EsignTemplateRecord[]>([]);
  const [groups, setGroups] = useState<ClientGroup[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [notLoaded, setNotLoaded] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    setLoadingTemplates(true);
    setLoadingGroups(true);
    setNotLoaded([]);
    esignApi
      .listTemplates()
      .then((r) => {
        setTemplates(r.templates || []);
        if (initialTemplate?.id && !r.templates?.some((t) => t.id === initialTemplate.id)) {
          setTemplates((prev) => [initialTemplate, ...prev]);
        }
      })
      .catch(() => {
        setTemplates(initialTemplate ? [initialTemplate] : []);
        setNotLoaded((lists) => [...lists, 'templates']);
      })
      .finally(() => setLoadingTemplates(false));

    Promise.all([communicationApi.getGroups(1, 200), communicationApi.getClients()])
      .then(([groupList, clientList]) => {
        setGroups(groupList || []);
        setClients(clientList || []);
      })
      .catch(() => {
        setGroups([]);
        setClients([]);
        setNotLoaded((lists) => [...lists, 'client groups']);
      })
      .finally(() => setLoadingGroups(false));
  }, [open, initialTemplate, attempt]);

  return {
    templates,
    groups,
    clients,
    loadingTemplates,
    loadingGroups,
    notLoaded,
    retry: () => setAttempt((n) => n + 1),
  };
}
