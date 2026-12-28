import { api } from '../../../utils/api';
import { openDocument } from '../../../utils/platform/openDocument';

/** Open a policy's stored document, in a tab that opens with the press. */
export function openPolicyDocument(
  ids: { policyId: string; clientId: string },
  fileName: string,
): Promise<boolean> {
  return openDocument(async () => {
    const { url } = await api.get<{ url: string }>(
      `/integrations/policy-documents/download?${new URLSearchParams(ids)}`,
    );
    return url;
  }, fileName);
}
