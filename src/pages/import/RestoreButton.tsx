import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { useStore, type Backup } from '../../data/store';
import { Button, Modal } from '../../components/ui';
import { readJSON } from '../../lib/platform';
import { fmtDate } from '../../lib/dates';

/** Brings the company's books back from a backup file. It asks first when that would replace books that are on this device. */
export function RestoreButton({ className, onDone }: { className?: string; onDone?: () => void }) {
  const input = useRef<HTMLInputElement>(null),
    [wait, setWait] = useState<unknown>();
  const go = async (x: unknown) => {
    setWait(undefined);
    if (await useStore.getState().restore(x)) onDone?.();
  };
  return (
    <div className={className}>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const x = await readJSON(f);
          if (useStore.getState().hasCompany) setWait(x ?? {});
          else go(x);
        }}
      />
      <Button icon={<Upload className="h-4 w-4" />} onClick={() => input.current?.click()}>
        استرجاع نسخة
      </Button>
      <Modal
        open={wait !== undefined}
        onClose={() => setWait(undefined)}
        title="استبدال البيانات الموجودة بالنسخة؟"
        sub={(wait as Backup)?.savedAt ? `نسخة ${fmtDate((wait as Backup).savedAt.slice(0, 10))}` : undefined}
        width={400}
        footer={
          <>
            <Button onClick={() => setWait(undefined)}>إلغاء</Button>
            <Button variant="danger" onClick={() => go(wait)}>
              استبدال
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink-2">ما أدخلته بعد تاريخ النسخة يُمسح من هذا الجهاز.</p>
      </Modal>
    </div>
  );
}
