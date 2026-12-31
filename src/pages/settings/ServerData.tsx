import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Database, Download, FileSpreadsheet, RotateCcw, Server } from 'lucide-react';
import { ask, useSession } from '../../data/remote';
import { useDB, useStore } from '../../data/store';
import { Badge, Button, Card, CardHeader, Modal, Stat } from '../../components/ui';
import { downloadJSON } from '../../lib/export';
import { num } from '../../lib/format';
import { TODAY } from '../../lib/dates';
import { Password, Wrong } from '../door/parts';

/** The company's books on its server: a copy for the manager's own device, more files, and a clean start after a trial. */
export function ServerData() {
  const db = useDB(),
    v = useStore(s => s.v),
    nav = useNavigate(),
    { toast } = useStore.getState(),
    [busy, setBusy] = useState(false),
    [again, setAgain] = useState(false);
  const copy = async () => {
    setBusy(true);
    try {
      if (await downloadJSON(`نسخة-حلاوة-النكهة-${TODAY}`, await ask('backup'))) {
        useSession.setState({ copyDue: false });
        toast('النسخة على جهازك الآن. احفظها في مكان آمن', 'ok');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'bad');
    }
    setBusy(false);
  };
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader
          title="بيانات الشركة"
          sub="على سيرفر الشركة، وكل الأجهزة تعمل عليها"
          icon={<Server className="h-4 w-4" />}
          actions={<Badge tone="ok">مشتركة بين الأجهزة</Badge>}
        />
        <div className="grid grid-cols-3 gap-4">
          <Stat label="أصناف" value={num(db.products.length)} />
          <Stat label="فواتير" value={num(db.invoices.length)} />
          <Stat label="عمليات مسجلة" value={num(v)} />
        </div>
        <p className="mt-3 text-sm leading-6 text-ink-2">
          السيرفر يأخذ نسخة كل ليلة لوحده. نزّل نسخة على جهازك أيضاً كلما ذكّرك النظام. فيها كل بيانات الشركة، فلا ترسلها لأحد.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} icon={<Download className="h-4 w-4" />} onClick={copy}>
            تنزيل نسخة
          </Button>
          <Button icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => nav('/import')}>
            استيراد من إكسل
          </Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="بداية جديدة" sub="بعد فترة التجربة، قبل بدء العمل الفعلي" icon={<Database className="h-4 w-4" />} />
        <p className="text-sm leading-6 text-ink-2">
          تبدأ الشركة بدفاتر فارغة، ويبقى المستخدمون كما هم. الدفاتر الحالية لا تُحذف، بل تُحفظ في ملف على السيرفر.
        </p>
        <Button variant="danger" className="mt-3" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setAgain(true)}>
          بدء دفاتر جديدة
        </Button>
      </Card>
      {again && <Restart onClose={() => setAgain(false)} />}
    </div>
  );
}
function Restart({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="بدء دفاتر جديدة؟"
      sub="يتوقف العمل على الدفاتر الحالية عند كل الموظفين فوراً"
      width={420}
      footer={
        <>
          <Button onClick={onClose}>إلغاء</Button>
          <Button
            variant="danger"
            disabled={!password || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await ask('restart', { password });
                location.reload();
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
                setBusy(false);
              }
            }}
          >
            بدء دفاتر جديدة
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Password
          label="كلمة السر للتأكيد"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
        {error && <Wrong>{error}</Wrong>}
      </div>
    </Modal>
  );
}
