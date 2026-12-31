import { useState } from 'react';
import { Download, FileDown, FileText, Share2 } from 'lucide-react';
import { SERVER } from '../data/remote';
import { useDB, useStore } from '../data/store';
import type { DB } from '../data/types';
import { saleOf, type TaxDoc } from '../lib/einvoice/paper';
import { downloadFile } from '../lib/export';
import { num } from '../lib/format';
import { drawSalesPdf } from '../lib/pdf/load';
import { sendFile, sendsFiles } from '../lib/platform';
import { INTERNAL, TRIAL, salesPaper } from '../lib/salesPaper';
import { useCode } from './einvoice';
import { Button, Modal } from './ui';

/** The electronic invoice, once it is the final one: approved, or one that needs no approval. */
async function xmlOf(db: DB, d: TaxDoc) {
  const { status } = d.zatca,
    final = status === 'cleared' || status === 'reported' || (status === 'pending' && saleOf(db, d).kind === 'simplified');
  if (!SERVER || !final) return;
  const r = await fetch(`/api/einvoice/file?id=${encodeURIComponent(d.id)}`);
  if (!r.ok) throw new Error(`${r.status}`);
  return {
    name: /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `${d.id}.xml`,
    body: new Uint8Array(await r.arrayBuffer()),
  };
}

/** The paper as a file for the customer. From a phone it goes on to WhatsApp or the mail, on a computer it is saved. */
export function PdfTax({ d }: { d: TaxDoc }) {
  const db = useDB(),
    toast = useStore(s => s.toast),
    { code, held, late } = useCode(d),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState<File>();
  const make = async () => {
    setBusy(true);
    try {
      const body = await drawSalesPdf({
          paper: salesPaper(db, d),
          seal: code ? { code } : { text: INTERNAL },
          notes: [late, SERVER ? undefined : TRIAL[db.mode]].filter(x => x !== undefined),
          xml: await xmlOf(db, d),
          made: new Date(),
        }),
        file = new File([body as Uint8Array<ArrayBuffer>], `${d.id}.pdf`, { type: 'application/pdf' });
      if (!sendsFiles(file)) await downloadFile(file);
      else if ((await sendFile(file)) === 'late') setReady(file);
    } catch (e) {
      console.error(e);
      toast('تعذر تجهيز ملف PDF. تأكد من الاتصال وحاول مرة أخرى', 'bad');
    }
    setBusy(false);
  };
  return (
    <>
      <Button disabled={!!held || busy} title={held} icon={<FileDown className="h-4 w-4" />} onClick={make}>
        {busy ? 'جاري التجهيز' : 'PDF'}
      </Button>
      {ready && (
        <Modal
          open
          onClose={() => setReady(undefined)}
          width={380}
          title="الملف جاهز"
          footer={
            <>
              <Button icon={<Download className="h-4 w-4" />} onClick={() => downloadFile(ready)}>
                احفظه في الجوال
              </Button>
              <Button variant="primary" icon={<Share2 className="h-4 w-4" />} onClick={() => sendFile(ready)}>
                أرسله
              </Button>
            </>
          }
        >
          <div className="flex items-center gap-3 rounded-xl bg-canvas p-3">
            <FileText className="h-7 w-7 shrink-0 text-plum-700" />
            <div className="min-w-0">
              <div className="num truncate text-sm font-semibold">{ready.name}</div>
              <div className="text-2xs text-ink-3">{num(Math.ceil(ready.size / 1024))} كيلوبايت</div>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
