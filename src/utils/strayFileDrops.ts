/**
 * Leaves the page alone when a file is dropped where nothing takes it.
 *
 * The browser opens such a file, in some browsers in place of the page and of
 * everything typed on it. An upload area has taken its file, and said so, by
 * the time the event gets here; a file field does it after us, by itself.
 */
export function ignoreStrayFileDrops(): void {
  const ignore = (event: DragEvent) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
    if (event.target instanceof HTMLInputElement && event.target.type === 'file') return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', ignore);
  window.addEventListener('drop', ignore);
}
