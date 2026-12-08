import { useEffect, useState } from 'react';
import type { PdfFile } from './file-viewer-pdf';
import type { FileSize } from './file-viewer-zoom';

// INV-105: what FileViewer shows once the bytes are read: an image (JPG, PNG) or a PDF (through pdf.js, loaded only now).

export type FileContent =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly kind: 'image'; readonly url: string; readonly natural: FileSize }
  | { readonly status: 'ready'; readonly kind: 'pdf'; readonly pdf: PdfFile };

export const isPdf = (mimeType: string): boolean => mimeType === 'application/pdf';

async function openImage(blob: Blob): Promise<{ url: string; natural: FileSize }> {
  const url = URL.createObjectURL(blob);
  try {
    const probe = new Image();
    probe.src = url;
    await probe.decode();
    return { url, natural: { width: probe.naturalWidth, height: probe.naturalHeight } };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

async function openPdfBlob(blob: Blob): Promise<PdfFile> {
  const { openPdf } = await import('./file-viewer-pdf');
  return openPdf(await blob.arrayBuffer());
}

/** Opens the bytes as an image or a PDF; a damaged file is an error ("Файлът не се зареди"). */
export function useFileContent(blob: Blob | null, mimeType: string): FileContent {
  const [content, setContent] = useState<FileContent>({ status: 'loading' });

  useEffect(() => {
    if (blob === null) {
      setContent({ status: 'loading' });
      return;
    }
    let active = true;
    let release: () => void = () => undefined;
    setContent({ status: 'loading' });
    if (isPdf(mimeType)) {
      openPdfBlob(blob).then(
        (pdf) => {
          release = () => pdf.destroy();
          if (active) setContent({ status: 'ready', kind: 'pdf', pdf });
          else release();
        },
        () => {
          if (active) setContent({ status: 'error' });
        },
      );
    } else {
      openImage(blob).then(
        ({ url, natural }) => {
          release = () => URL.revokeObjectURL(url);
          if (active) setContent({ status: 'ready', kind: 'image', url, natural });
          else release();
        },
        () => {
          if (active) setContent({ status: 'error' });
        },
      );
    }
    return () => {
      active = false;
      release();
    };
  }, [blob, mimeType]);

  return content;
}
