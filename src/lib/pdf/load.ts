import bold from '../../assets/pdf/IBMPlexSansArabic-SemiBold.woff?url';
import colours from '../../assets/pdf/sRGB2014.icc?url';
import regular from '../../assets/pdf/IBMPlexSansArabic-Regular.woff?url';
import type { SalesPdf } from './salesPdf';

const bytes = async (url: string) => {
  // A small file, and every file of the version that opens from a disk, is written into the program itself
  if (url.startsWith('data:')) return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};
let maker: Promise<(job: SalesPdf) => Promise<Uint8Array>> | undefined;
/** What draws PDF files is a program of its own size, so it comes when the first one is asked for. */
const load = () =>
  Promise.all([import('./salesPdf'), bytes(regular), bytes(bold), bytes(colours)]).then(
    ([{ salesPdf }, regular, bold, colours]) =>
      (job: SalesPdf) =>
        salesPdf(job, { regular, bold, colours }),
  );
export async function drawSalesPdf(job: SalesPdf) {
  try {
    return await (
      await (maker ??= load())
    )(job);
  } catch (e) {
    // The line may have been down. The next press asks again
    maker = undefined;
    throw e;
  }
}
