// The time the address of a saved file lives after the click: the browser reads the file after it, so the address is
// given back later, as FileSaver.js does.
const ADDRESS_LIFE_MS = 40_000;

// Gives the browser a file to save under its name (INV-228 К6: the PDF of an invoice, made by the server at the
// click). The bytes come in base64, as the JSON answers of the api carry them.
export function saveFile(fileName: string, contentBase64: string, mime: string): void {
  const bytes = Uint8Array.from(atob(contentBase64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), ADDRESS_LIFE_MS);
}
