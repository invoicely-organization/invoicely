// Gives the browser a file to save under its name (INV-228 К6: the PDF of an invoice, made by the server at the
// click). The bytes come in base64, as the JSON answers of the api carry them.
export function saveFile(fileName: string, contentBase64: string, mime: string): void {
  const bytes = Uint8Array.from(atob(contentBase64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
