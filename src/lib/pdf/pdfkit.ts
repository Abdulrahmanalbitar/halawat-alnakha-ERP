// @ts-expect-error The library brings no types of its own. Below is the part of it that the papers use
import Library from 'pdfkit';

type Draw = () => void;
export interface StructOptions {
  alt?: string;
  scope?: 'Column' | 'Row';
}
export interface Struct {
  add(child: Struct | Draw): Struct;
}
interface Options {
  size: 'A4';
  margin: number;
  font: Uint8Array;
  pdfVersion: '1.7';
  subset: 'PDF/A-3a';
  tagged: true;
  lang: string;
  displayTitle: boolean;
  bufferPages: boolean;
  info: Record<string, string | Date>;
}
export interface PDFDocument {
  readonly page: { width: number; height: number };
  readonly _root: { data: Record<string, unknown> };
  /** The typefaces in use. `unicode` has the letters behind each sign that is drawn. */
  readonly _fontFamilies: Record<string, { unicode: number[][] }>;
  _addColorOutputIntent: () => void;
  on(event: 'data', f: (chunk: Uint8Array) => void): this;
  on(event: 'end', f: () => void): this;
  on(event: 'error', f: (e: unknown) => void): this;
  end(): void;

  addPage(): this;
  bufferedPageRange(): { start: number; count: number };
  switchToPage(n: number): this;

  registerFont(name: string, data: Uint8Array): this;
  font(name: string, size: number): this;
  fillColor(color: string): this;
  widthOfString(text: string, options: { features: string[] }): number;
  text(text: string, x: number, y: number, options: { lineBreak: false; features: string[]; baseline: 'alphabetic' }): this;

  save(): this;
  restore(): this;
  translate(x: number, y: number): this;
  scale(factor: number): this;
  rect(x: number, y: number, w: number, h: number): this;
  roundedRect(x: number, y: number, w: number, h: number, r: number): this;
  moveTo(x: number, y: number): this;
  lineTo(x: number, y: number): this;
  path(outline: string): this;
  lineWidth(w: number): this;
  dash(length: number, options: { space: number }): this;
  fill(color: string): this;
  stroke(color: string): this;

  struct(type: string, options?: StructOptions, children?: Draw): Struct;
  addStructure(s: Struct): this;
  markContent(tag: 'Artifact', options: { type: 'Layout' | 'Pagination' }): this;
  endMarkedContent(): this;

  ref(data: Record<string, unknown>): { end(data?: Uint8Array): void };
  file(
    data: Uint8Array,
    options: {
      name: string;
      type: string;
      relationship: 'Alternative';
      description: string;
      creationDate: Date;
      modifiedDate: Date;
    },
  ): void;
}
export const newDocument = (options: Options): PDFDocument => new Library(options);
