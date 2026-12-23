import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Tabs, TabsContent } from '../../../../../ui/tabs';
import { SegmentedList, SegmentedTrigger, useUrlState } from '../../../../layout/page';
import { RoADraft } from '../DraftRoAInterface';
import { UserCheck } from 'lucide-react';
import { useClientSearch } from '../../hooks/useClientSearch';
import { useClient } from '../../hooks/useClient';
import { useRoAClientContext } from '../../hooks/useRoAClientContext';
import { ClientSearchResult } from '../../types';
import { ClientSearchPanel } from './ClientSearchPanel';
import { NewClientForm } from './NewClientForm';

interface RoAStepClientProps {
  draft: RoADraft | null;
  onUpdate: (updates: Partial<RoADraft>) => void;
}

const CLIENT_MODES = ['existing', 'new'] as const;
type ClientMode = (typeof CLIENT_MODES)[number];

export function RoAStepClient({ draft, onUpdate }: RoAStepClientProps) {
  // Existing or new client, in the address (?roaClient=new).
  const [clientMode, setClientMode] = useUrlState<ClientMode>(
    'roaClient',
    'existing',
    CLIENT_MODES,
  );
  const { searchTerm, setSearchTerm, results: searchResults, isSearching } = useClientSearch();

  // Fetch full client details for selected client
  const { data: clientDetails } = useClient(draft?.clientId);
  const { data: clientContext } = useRoAClientContext(draft?.clientId);

  React.useEffect(() => {
    if (!draft?.clientId || clientContext?.clientSnapshot.clientId !== draft.clientId) return;
    if (draft.contextCapturedAt === clientContext.clientSnapshot.capturedAt) return;

    onUpdate({
      clientSnapshot: clientContext.clientSnapshot,
      adviserSnapshot: clientContext.adviserSnapshot,
      contextCapturedAt: clientContext.clientSnapshot.capturedAt,
    });
  }, [clientContext, draft?.clientId, draft?.contextCapturedAt, onUpdate]);

  const handleSelectExistingClient = (client: ClientSearchResult) => {
    onUpdate({
      clientId: client.user_id,
      clientData: undefined,
      ...(draft?.clientId !== client.user_id
        ? { clientSnapshot: undefined, contextCapturedAt: undefined }
        : {}),
    });
    setSearchTerm('');
  };

  const handleNewClientChange = (data: NonNullable<RoADraft['clientData']>) => {
    onUpdate({
      clientData: data,
      clientId: undefined,
      clientSnapshot: undefined,
      contextCapturedAt: undefined,
    });
  };

  const getSelectedClient = () => {
    if (draft?.clientId) {
      if (clientContext?.clientSnapshot) {
        const contact = clientContext.clientSnapshot.contactInformation;
        return {
          id: clientContext.clientSnapshot.clientId,
          firstName:
            String(clientContext.clientSnapshot.personalInformation.firstName || '').trim() ||
            clientContext.clientSnapshot.displayName.split(' ')[0] ||
            '',
          lastName:
            String(clientContext.clientSnapshot.personalInformation.lastName || '').trim() ||
            clientContext.clientSnapshot.displayName.split(' ').slice(1).join(' ') ||
            '',
          email: String(
            clientContext.clientSnapshot.personalInformation.email || contact.email || '',
          ),
          mobile: String(
            clientContext.clientSnapshot.personalInformation.cellphone || contact.cellphone || '',
          ),
          riskProfile: String(
            (
              clientContext.clientSnapshot.riskProfile as {
                profile?: string;
                riskCategory?: string;
              } | null
            )?.profile ||
              (
                clientContext.clientSnapshot.riskProfile as {
                  profile?: string;
                  riskCategory?: string;
                } | null
              )?.riskCategory ||
              (
                clientContext.clientSnapshot.profile?.riskAssessment as
                  { riskCategory?: string } | undefined
              )?.riskCategory ||
              'N/A',
          ),
        };
      }

      // Check fetched client details (Priority for existing clients)
      if (clientDetails) {
        return {
          id: clientDetails.user_id,
          firstName: clientDetails.first_name,
          lastName: clientDetails.last_name,
          email: clientDetails.email,
          mobile: clientDetails.phone || '',
          riskProfile: 'N/A',
        };
      }

      // Check search results (Fallback)
      const searchResult = searchResults.find((c) => c.user_id === draft.clientId);
      if (searchResult) {
        return {
          id: searchResult.user_id,
          firstName: searchResult.first_name,
          lastName: searchResult.last_name,
          email: searchResult.email,
          mobile: searchResult.phone || '',
          riskProfile: 'N/A',
        };
      }
    }
    return null;
  };

  const selectedClient = getSelectedClient();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-xl font-semibold mb-2">Select client</h2>
        <p className="text-muted-foreground">
          Choose an existing client or create a new client profile for this Record of Advice
        </p>
      </div>

      {/* Current Selection Display */}
      {(selectedClient || draft?.clientData) && (
        <Card className="border-green-200 bg-green-50">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-green-800">
              <UserCheck className="h-5 w-5" />
              Selected client
            </CardTitle>
          </CardHeader>
          <CardContent>
            {selectedClient ? (
              <div className="space-y-2">
                <p className="font-medium">
                  {selectedClient.firstName} {selectedClient.lastName}
                </p>
                <p className="text-sm text-muted-foreground">{selectedClient.email}</p>
                <p className="text-sm text-muted-foreground">{selectedClient.mobile}</p>
                <p className="text-sm text-muted-foreground">
                  Risk profile: {selectedClient.riskProfile}
                </p>
              </div>
            ) : (
              draft?.clientData && (
                <div className="space-y-2">
                  <p className="font-medium">
                    {draft.clientData.firstName} {draft.clientData.lastName}
                  </p>
                  <p className="text-sm text-muted-foreground">{draft.clientData.email}</p>
                  <p className="text-sm text-muted-foreground">{draft.clientData.mobile}</p>
                  <p className="text-sm text-muted-foreground">New client profile</p>
                </div>
              )
            )}
          </CardContent>
        </Card>
      )}

      {/* Client Selection Interface */}
      <Tabs
        value={clientMode}
        onValueChange={(v) => setClientMode(v as ClientMode)}
        className="space-y-6"
      >
        <SegmentedList aria-label="Client">
          <SegmentedTrigger value="existing">Select existing client</SegmentedTrigger>
          <SegmentedTrigger value="new">Create new client</SegmentedTrigger>
        </SegmentedList>

        {/* Existing Client Tab */}
        <TabsContent value="existing" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Search existing clients</CardTitle>
            </CardHeader>
            <ClientSearchPanel
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              results={searchResults}
              isSearching={isSearching}
              onSelectClient={handleSelectExistingClient}
              selectedClientId={draft?.clientId}
            />
          </Card>
        </TabsContent>

        {/* New Client Tab */}
        <TabsContent value="new" className="space-y-4">
          <NewClientForm onDataChange={handleNewClientChange} initialData={draft?.clientData} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
