/** The filename a Content-Disposition header names, or fallback when it names none. */
export function filenameOf(disposition: string | null, fallback: string): string {
  const match = /filename="?([^";]+)"?/.exec(disposition ?? '');
  return match?.[1] ?? fallback;
}

/** Saves blob as filename, as the browser saves any download. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Revoked once the click has handed the file over; revoking at once may cancel it.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}
