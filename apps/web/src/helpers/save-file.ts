// The time the address of a saved file lives after the click: the browser reads the file after it.
const ADDRESS_LIFE_MS = 1000;

// Gives the browser a file to save under its name: „Изтегли“ of the file viewer, and „Свали PDF“ of an issued invoice
// (INV-228 К6).
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), ADDRESS_LIFE_MS);
}

// The bytes of a file that a JSON answer of the api carries in base64 (INV-228: the PDF of an invoice).
export function blobOfBase64(contentBase64: string, mime: string): Blob {
  return new Blob([Uint8Array.from(atob(contentBase64), (char) => char.charCodeAt(0))], { type: mime });
}
