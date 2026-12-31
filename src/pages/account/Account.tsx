import { useState } from 'react';
import { KeyRound, LogOut, MonitorSmartphone, Smartphone, UserRound } from 'lucide-react';
import { ask, useSession } from '../../data/remote';
import { reload } from '../../data/live';
import { useStore } from '../../data/store';
import { Badge, Button, Card, CardHeader, KV, Modal, PageHeader } from '../../components/ui';
import { deviceName } from '../../lib/device';
import { Form, HINT, Password, useSend } from '../door/parts';
import { SecondStep } from '../door/SecondStep';
import { tell, useAsk } from '../settings/useAsk';

interface Device {
  id: string;
  used: number;
  stay: boolean;
  ip: string;
  agent: string;
  /** The one he is sitting at. */
  here: boolean;
}
const when = (ms: number) =>
  new Date(ms).toLocaleString('ar-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Riyadh',
  });

/** A person's own account: his password, the second step on his phone, and the devices he is signed in on. */
export default function Account() {
  const me = useSession(s => s.me),
    { data: devices = [], again } = useAsk<Device[]>('me/devices'),
    { toast } = useStore.getState(),
    [step, setStep] = useState<'on' | 'off'>();
  if (!me) return null;
  return (
    <div>
      <PageHeader title="حسابي" sub="ما تغيّره هنا يخص دخولك أنت فقط" />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <CardHeader title="بياناتي" icon={<UserRound className="h-4 w-4" />} />
            <div className="divide-y divide-line">
              <KV k="الاسم" v={me.name} />
              <KV k="اسم الدخول" v={<span className="num">{me.login}</span>} />
              <KV k="الدور" v={me.roleName} />
            </div>
            <p className="mt-3 text-xs text-ink-3">الاسم والدور يغيّرهما مدير النظام.</p>
          </Card>
          <Card>
            <CardHeader
              title="التحقق بخطوتين"
              sub="حتى لو عرف أحد كلمة سرك، لا يدخل بدون جوالك"
              icon={<Smartphone className="h-4 w-4" />}
              actions={<Badge tone={me.code ? 'ok' : 'gold'}>{me.code ? 'مفعّل' : 'غير مفعّل'}</Badge>}
            />
            {me.code ? (
              <Button variant="danger" onClick={() => setStep('off')}>
                إيقاف
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setStep('on')}>
                تفعيل على جوالي
              </Button>
            )}
          </Card>
          <Card>
            <CardHeader
              title="الأجهزة التي دخلت منها"
              icon={<MonitorSmartphone className="h-4 w-4" />}
              actions={
                devices.length > 1 && (
                  <Button
                    size="sm"
                    icon={<LogOut className="h-3.5 w-3.5" />}
                    onClick={async () => (await tell('me/devices/end', {}, 'خرج حسابك من باقي الأجهزة')) && again()}
                  >
                    الخروج من الباقي
                  </Button>
                )
              }
            />
            <div className="divide-y divide-line">
              {devices.map(d => (
                <div key={d.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      {deviceName(d.agent)}
                      {d.here && <Badge tone="ok">هذا الجهاز</Badge>}
                    </div>
                    <div className="text-2xs text-ink-3">
                      آخر استخدام {when(d.used)} · <span className="num">{d.ip}</span>
                      {d.stay && ' · يبقى داخلاً 30 يوماً'}
                    </div>
                  </div>
                  {!d.here && (
                    <Button
                      size="sm"
                      onClick={async () => (await tell('me/devices/end', { id: d.id }, 'خرج حسابك من ذلك الجهاز')) && again()}
                    >
                      إخراج
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>
        <Card>
          <CardHeader title="تغيير كلمة السر" sub="تخرج باقي أجهزتك، ويبقى هذا" icon={<KeyRound className="h-4 w-4" />} />
          <Change onDone={() => (toast('تغيّرت كلمة السر', 'ok'), void again())} />
        </Card>
      </div>
      {step === 'on' && (
        <Modal open onClose={() => setStep(undefined)} title="تفعيل التحقق بخطوتين" width={440}>
          <SecondStep
            onDone={() => {
              setStep(undefined);
              void reload();
            }}
          />
        </Modal>
      )}
      {step === 'off' && <TurnOff onClose={() => setStep(undefined)} />}
    </div>
  );
}

function Change({ onDone }: { onDone: () => void }) {
  const [x, setX] = useState({ old: '', password: '' }),
    { busy, error, send } = useSend();
  return (
    <Form
      busy={busy}
      error={error}
      label="تغيير كلمة السر"
      disabled={!x.old || !x.password}
      onSend={() =>
        send(async () => {
          await ask('me/password', x);
          setX({ old: '', password: '' });
          onDone();
        })
      }
    >
      <Password
        label="كلمة السر الحالية"
        autoComplete="current-password"
        value={x.old}
        onChange={e => setX({ ...x, old: e.target.value })}
      />
      <Password
        label="كلمة السر الجديدة"
        autoComplete="new-password"
        hint={HINT}
        value={x.password}
        onChange={e => setX({ ...x, password: e.target.value })}
      />
    </Form>
  );
}
function TurnOff({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState(''),
    { busy, error, send } = useSend();
  return (
    <Modal open onClose={onClose} title="إيقاف التحقق بخطوتين" sub="يصير الدخول بكلمة السر وحدها" width={400}>
      <Form
        busy={busy}
        error={error}
        label="إيقاف"
        disabled={!password}
        onSend={() =>
          send(async () => {
            await ask('me/code/off', { password });
            onClose();
            await reload();
          })
        }
      >
        <Password
          label="كلمة السر للتأكيد"
          autoComplete="current-password"
          value={password}
          onChange={e => setPassword(e.target.value)}
        />
      </Form>
    </Modal>
  );
}
