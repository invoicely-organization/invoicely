// The part of pdfkit (a dependency of apps/api since INV-106) that the sample generator uses. pdfkit ships no types and
// @types/pdfkit is not a dependency, so the generator declares only what it calls.
declare module 'pdfkit' {
  interface PDFDocumentOptions {
    size?: string;
    margins?: { top: number; bottom: number; left: number; right: number };
    compress?: boolean;
    autoFirstPage?: boolean;
    font?: string;
    info?: {
      Title?: string;
      Author?: string;
      Subject?: string;
      Producer?: string;
      Creator?: string;
      CreationDate?: Date;
    };
  }

  interface TextOptions {
    width?: number;
    align?: 'left' | 'center' | 'right';
    lineBreak?: boolean;
  }

  class PDFDocument {
    constructor(options?: PDFDocumentOptions);
    registerFont(name: string, src: string): this;
    font(name: string): this;
    fontSize(size: number): this;
    fillColor(color: string): this;
    strokeColor(color: string): this;
    lineWidth(width: number): this;
    text(text: string, x: number, y: number, options?: TextOptions): this;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    stroke(): this;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'end', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    end(): void;
  }

  export default PDFDocument;
}
