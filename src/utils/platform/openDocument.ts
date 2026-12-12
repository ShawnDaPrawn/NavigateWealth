/** Keep the browser's user gesture while the server issues the temporary URL. */
export async function openDocument(getUrl: () => Promise<string>, fileName: string) {
  const tab = window.open('', '_blank');
  if (!tab) throw new Error('Popup blocked');
  try {
    tab.opener = null;
    const url = await getUrl();
    if (tab.closed) return false;

    // Older Records of Advice may be embedded. Download those bytes rather
    // than navigating the new tab to a data URI, which browsers block.
    if (/^data:[\w.+-]+\/[\w.+-]+;base64,/i.test(url)) {
      tab.close();
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName || 'document';
      link.click();
      return true;
    }
    if (new URL(url).protocol !== 'https:') throw new Error('Invalid document URL');
    tab.location.replace(url);
    return true;
  } catch (error) {
    tab.close();
    throw error;
  }
}
