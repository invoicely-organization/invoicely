// The part of pdfkit (a dependency of apps/api) that the api and the sample generator use: the PDF of an
// issued invoice (modules/invoicing) and scripts/samples. pdfkit ships no types and @types/pdfkit is not a
// dependency, so only what is called is declared.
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
    heightOfString(text: string, options?: TextOptions): number;
    widthOfString(text: string, options?: TextOptions): number;
    currentLineHeight(includeGap?: boolean): number;
    addPage(): this;
    moveTo(x: number, y: number): this;
    lineTo(x: number, y: number): this;
    rect(x: number, y: number, width: number, height: number): this;
    stroke(): this;
    on(event: 'data', listener: (chunk: Buffer) => void): this;
    on(event: 'end', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
    end(): void;
  }

  export default PDFDocument;
}
