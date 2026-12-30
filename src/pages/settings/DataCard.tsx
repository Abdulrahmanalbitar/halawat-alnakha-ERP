import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Database, Download, FileSpreadsheet, FlaskConical, RotateCcw, Trash2 } from 'lucide-react';
import { useDB, useStore } from '../../data/store';
import { Badge, Button, Card, CardHeader, Modal, Stat } from '../../components/ui';
import { arCount } from '../../lib/ar';
import { diffDays, relDays, TODAY } from '../../lib/dates';
import { num } from '../../lib/format';
import { downloadJSON } from '../../lib/export';
import { RestoreButton } from '../import/RestoreButton';

/** Which books are open, and everything that can be done with them: switch, back up, restore, clear. */
export function DataCard() {
  const db = useDB(),
    nav = useNavigate(),
    ops = useStore(s => s.ops),
    hasCompany = useStore(s => s.hasCompany),
    copied = useStore(s => s.copied),
    { open, reset, backup, copiedTo, dropCompany } = useStore.getState(),
    [ask, setAsk] = useState<'reset' | 'drop' | null>(null),
    own = db.mode === 'company';
  const later = ops.length - copied.ops,
    last = !copied.at
      ? 'لم تُؤخذ نسخة احتياطية بعد.'
      : `آخر نسخة ${relDays(diffDays(copied.at.slice(0, 10), TODAY))} الساعة ${copied.at.slice(11)}، ${
          later > 0 ? `وبعدها ${arCount(later, ['عملية واحدة', 'عمليتان', 'عمليات', 'عملية'])} ليست فيها.` : 'وفيها كل عملياتك.'
        }`;
  const copy = async () => {
    const b = backup();
    if (await downloadJSON(`نسخة-حلاوة-النكهة-${TODAY}`, b)) copiedTo(b);
  };
  const go = (mode: typeof db.mode) => {
    open(mode);
    nav('/');
  };
  const here = <Badge tone="ok">مفتوحة الآن</Badge>;
  const figures = (
    <div className="grid grid-cols-3 gap-4">
      <Stat label="أصناف" value={num(db.products.length)} />
      <Stat label="فواتير" value={num(db.invoices.length)} />
      <Stat label="عمليات أدخلتها" value={num(ops.length)} />
    </div>
  );
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="بيانات الشركة" icon={<Building2 className="h-4 w-4" />} actions={own && here} />
        {hasCompany ? (
          <>
            {own && figures}
            <p className="mt-3 text-sm leading-6 text-ink-2">
              محفوظة في هذا المتصفح على هذا الجهاز فقط، ولا يراها أحد غيرك. خذ نسخة احتياطية في نهاية كل يوم عمل.
            </p>
            {own && <p className="mt-1 text-xs text-ink-3">{last}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {!own && (
                <Button variant="primary" onClick={() => go('company')}>
                  فتح بيانات الشركة
                </Button>
              )}
              <Button variant={own ? 'primary' : 'outline'} icon={<Download className="h-4 w-4" />} onClick={copy}>
                نسخة احتياطية
              </Button>
              <RestoreButton onDone={() => nav('/')} />
              <Button icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => nav('/import')}>
                استيراد من إكسل
              </Button>
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setAsk('drop')}>
                حذف
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm leading-6 text-ink-2">
              افتح النظام على أصناف الشركة وعملائها من ملفات الإكسل، أو ابدأ فارغاً. البيانات التجريبية تبقى كما هي وترجع لها متى
              أردت.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => nav('/import')}>
                البدء ببيانات الشركة
              </Button>
              <RestoreButton onDone={() => nav('/')} />
            </div>
          </>
        )}
      </Card>
      <Card>
        <CardHeader
          title="البيانات التجريبية"
          sub="كل الأسماء والأرقام فيها وهمية"
          icon={<FlaskConical className="h-4 w-4" />}
          actions={!own && here}
        />
        {!own && figures}
        <p className="mt-3 text-sm leading-6 text-ink-2">
          {own ? 'تفيد في تجربة أي شاشة قبل استخدامها على بيانات الشركة.' : 'ما تدخله هنا يُحفظ في متصفحك، وإعادة الضبط تمسحه.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {own ? (
            <Button onClick={() => go('demo')}>فتح البيانات التجريبية</Button>
          ) : (
            <Button
              variant="danger"
              disabled={!ops.length}
              icon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setAsk('reset')}
            >
              إعادة الضبط
            </Button>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="التصدير" icon={<Database className="h-4 w-4" />} />
        <p className="text-sm leading-6 text-ink-2">كل السجلات المفتوحة الآن بصيغة JSON، تفيد عند نقلها للخادم.</p>
        <Button
          className="mt-3"
          icon={<Download className="h-4 w-4" />}
          onClick={() => downloadJSON(`halawat-erp-${TODAY}`, { ...db, accountIndex: undefined })}
        >
          تنزيل كل السجلات
        </Button>
      </Card>
      <Modal
        open={!!ask}
        onClose={() => setAsk(null)}
        title={ask === 'drop' ? 'حذف بيانات الشركة من هذا الجهاز؟' : 'مسح عملياتك التجريبية؟'}
        sub={ask === 'drop' ? 'لا يمكن استرجاعها إلا من نسخة احتياطية' : `${num(ops.length)} عملية ستُمسح ولا يمكن استرجاعها`}
        width={420}
        footer={
          <>
            <Button onClick={() => setAsk(null)}>إلغاء</Button>
            {ask === 'drop' && (
              <Button icon={<Download className="h-4 w-4" />} onClick={copy}>
                خذ نسخة أولاً
              </Button>
            )}
            <Button
              variant="danger"
              onClick={() => {
                if (ask === 'drop') dropCompany();
                else reset();
                setAsk(null);
              }}
            >
              {ask === 'drop' ? 'حذف نهائي' : 'مسح وإعادة الضبط'}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-ink-2">
          {ask === 'drop'
            ? 'يُمسح كل ما أدخلته من فواتير وسندات وعملاء ومخزون، ويرجع النظام للبيانات التجريبية.'
            : 'ترجع الفواتير والسندات والمخزون كما كانت أول مرة.'}
        </p>
      </Modal>
    </div>
  );
}
