import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Branch as B, ShelfState } from '../../data/types';
import { useAct, useDB } from '../../data/store';
import { CITIES } from '../../data/geo/cities';
import { NotThere } from '../../components/ui';
import { useBack } from '../../components/my/Frame';
import { Area, Ask, Choose, Text } from '../../components/my/form';
import { Act, Block, Chip, ChipWrap, Page } from '../../components/my/parts';
import { useKept } from '../../components/my/useKept';
import { GRADE, SHELF } from '../../lib/plan';
import { newBranch } from '../customers/BranchForm';

/** One more shop of a customer, or what has changed about one. */
export default function Branch() {
  const db = useDB(),
    [params] = useSearchParams(),
    old = db.branches.find(b => b.id === params.get('id')),
    c = db.customers.find(x => x.id === (old?.customerId ?? params.get('customer')) && !x.guest);
  if (!c || (params.get('id') && !old))
    return (
      <Page title="فرع" parent="/my/customers">
        <NotThere title="هذا العميل ليس في قائمتك" list="رجوع إلى عملائي" to="/my/customers" />
      </Page>
    );
  return <Form first={old ?? newBranch(c.id, c.city)} name={c.name} />;
}
function Form({ first, name }: { first: B; name: string }) {
  const act = useAct(),
    back = useBack(),
    [b, setB] = useKept(() => first),
    [busy, setBusy] = useState(false),
    set = (x: Partial<B>) => setB({ ...b, ...x });
  return (
    <Page
      title={first.id ? 'تعديل الفرع' : 'فرع جديد'}
      sub={name}
      parent={`/my/customers/${first.customerId}`}
      footer={
        <Act
          op="branchSave"
          className="w-full"
          busy={busy}
          disabled={!b.name.trim()}
          onClick={async () => {
            setBusy(true);
            const { ok } = await act('branchSave', {
              branch: { ...b, name: b.name.trim(), district: b.district.trim(), note: b.note?.trim() || undefined },
            });
            setBusy(false);
            if (ok) back(`/my/customers/${first.customerId}`);
          }}
        >
          حفظ
        </Act>
      }
    >
      <Block className="space-y-4">
        <Ask label="اسم الفرع أو المعرض">
          <Text autoFocus={!first.id} value={b.name} onValue={name => set({ name })} />
        </Ask>
        <div className="grid grid-cols-2 gap-3">
          <Ask label="المدينة">
            <Choose value={b.city} onValue={city => set({ city })}>
              {[...new Set([...Object.keys(CITIES), b.city])].map(t => (
                <option key={t}>{t}</option>
              ))}
            </Choose>
          </Ask>
          <Ask label="الحي أو الشارع">
            <Text value={b.district} onValue={district => set({ district })} />
          </Ask>
          <Ask label="مدير الفرع">
            <Text value={b.manager} onValue={manager => set({ manager })} />
          </Ask>
          <Ask label="جواله">
            <Text digits placeholder="05" value={b.phone} onValue={phone => set({ phone })} />
          </Ask>
        </div>
      </Block>
      <Block className="mt-3 space-y-4">
        <div>
          <div className="mb-1.5 px-1 text-[13px] font-medium text-ink-2">حجمه</div>
          <ChipWrap>
            {(['A', 'B', 'C'] as const).map(k => (
              <Chip key={k} on={b.grade === k} onClick={() => set({ grade: k })}>
                {k} · {GRADE[k]}
              </Chip>
            ))}
          </ChipWrap>
        </div>
        <div>
          <div className="mb-1.5 px-1 text-[13px] font-medium text-ink-2">حالة الرف</div>
          <ChipWrap>
            {(Object.keys(SHELF) as ShelfState[]).map(k => (
              <Chip key={k} on={b.shelf === k} onClick={() => set({ shelf: k })}>
                {SHELF[k].label}
              </Chip>
            ))}
          </ChipWrap>
        </div>
        <Ask label="ملاحظة">
          <Area value={b.note} onValue={note => set({ note })} />
        </Ask>
      </Block>
    </Page>
  );
}
