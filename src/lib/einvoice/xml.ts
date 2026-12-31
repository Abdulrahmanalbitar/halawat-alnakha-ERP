/** A piece of an XML file: its name, its attributes, and either text or other pieces. */
export interface Tag {
  name: string;
  attrs?: Record<string, string>;
  inside: string | Tag[];
  /** Not covered by the seal of the document, because it carries the seal. */
  apart?: boolean;
}
type Piece = Tag | false | undefined;
export const tag = (name: string, inside: string | Piece[] = '', attrs?: Record<string, string>): Tag => ({
  name,
  attrs,
  inside: typeof inside === 'string' ? inside : inside.filter(x => !!x),
});

const clean = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;'),
  quoted = (s: string) => clean(s).replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;'),
  STEP = '    ';
/**
 * Writes a piece the way the canonical form of XML asks for, so what is written can be sealed as it is. `sealed` leaves out what
 * stands apart, and the line it stood on stays, as it does when the authority takes it out to check the seal. `short` closes an
 * empty piece in itself, as the block of the seal has them.
 */
export function write(x: Tag, { deep = 0, sealed = false, short = false } = {}): string {
  const attrs = Object.entries(x.attrs ?? {})
      .map(([k, v]) => ` ${k}="${quoted(v)}"`)
      .join(''),
    { inside } = x;
  if (short && !inside.length) return `<${x.name}${attrs}/>`;
  if (typeof inside === 'string' || !inside.length) return `<${x.name}${attrs}>${clean(String(inside))}</${x.name}>`;
  const lines = inside.map(
    y => STEP.repeat(deep + 1) + (sealed && y.apart ? '' : write(y, { deep: deep + 1, sealed, short: short || y.apart })),
  );
  return `<${x.name}${attrs}>\n${lines.join('\n')}\n${STEP.repeat(deep)}</${x.name}>`;
}
/** The whole file. */
export const file = (x: Tag) => `<?xml version="1.0" encoding="UTF-8"?>\n${write(x)}\n`;
