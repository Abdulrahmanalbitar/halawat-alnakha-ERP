import type { DB, Batch } from '../../data/types';
import { memo, velocity } from '../../lib/selectors';
import { addDays, daysFromToday, TODAY } from '../../lib/dates';

/** Two weeks of sales are needed before their pace says anything about what will be left over. */
export const paceKnown = (db: DB) => db.invoices.some(i => !i.opening && i.date <= addDays(TODAY, -14));
/**
 * Cartons of each batch that will probably still be unsold on its expiry day, at the current selling rate and FEFO order.
 * While that rate is not known yet, only batches that have expired are in it.
 */
export const leftoverAtExpiry = (db: DB) =>
  memo(db, 'leftover', () => {
    const out = new Map<string, number>(),
      known = paceKnown(db),
      vel = velocity(db);
    const by = new Map<string, Batch[]>();
    for (const b of db.batches)
      if (b.qty > 0 && (b.status === 'available' || b.status === 'expired' || b.status === 'quarantine' || b.status === 'hold'))
        (by.get(b.productId) ?? by.set(b.productId, []).get(b.productId)!).push(b);
    for (const [pid, list] of by) {
      const v = vel.get(pid) ?? 0;
      let soldSoFar = 0;
      for (const b of list.sort((a, c) => a.expiryDate.localeCompare(c.expiryDate))) {
        const days = Math.max(0, daysFromToday(b.expiryDate));
        if (days && !known) continue;
        const canSell = Math.max(0, v * days - soldSoFar);
        const sold = Math.min(b.qty, canSell);
        soldSoFar += sold;
        out.set(b.id, Math.round(b.qty - sold));
      }
    }
    return out;
  });
/** Everyone who received cartons of a batch, for recalls and trace-back. */
export function whoReceived(db: DB, batchId: string) {
  const m = new Map<string, { qty: number; invoices: string[]; last: string }>();
  for (const i of db.invoices)
    for (const l of i.lines)
      if (l.batchId === batchId) {
        const r = m.get(i.customerId) ?? { qty: 0, invoices: [], last: i.date };
        r.qty += l.qty;
        if (!r.invoices.includes(i.id)) r.invoices.push(i.id);
        r.last = i.date > r.last ? i.date : r.last;
        m.set(i.customerId, r);
      }
  return [...m.entries()].map(([customerId, r]) => ({ customerId, ...r })).sort((a, b) => b.qty - a.qty);
}
export const weekStarts = (n: number) => Array.from({ length: n }, (_, i) => addDays(TODAY, i * 7));

export const BIN_CAP = 110; // cartons on one pallet position
/** Spreads each batch over pallet positions, starting at its registered location and moving to the next free slot in the zone. */
export const binMap = (db: DB) =>
  memo(db, 'bins', () => {
    const m = new Map<string, { b: Batch; qty: number }[]>();
    const key = (z: string, slot: number) => `${z}-${String((slot % 12) + 1).padStart(2, '0')}-${Math.floor(slot / 12) + 1}`;
    for (const b of db.batches.filter(x => x.qty > 0)) {
      const [z, rack, level] = b.location.split('-');
      let slot = (Number(level) - 1) * 12 + Number(rack) - 1,
        left = b.qty;
      for (let guard = 0; left > 0 && guard < 96; guard++, slot = (slot + 1) % 48) {
        const k = key(z, slot),
          cur = m.get(k),
          usedQ = cur?.reduce((s, x) => s + x.qty, 0) ?? 0;
        const free = guard < 48 ? (guard === 0 || !cur ? BIN_CAP - usedQ : 0) : Math.max(0, BIN_CAP - usedQ);
        if (free <= 0) continue;
        const q = Math.min(free, left);
        left -= q;
        if (cur) cur.push({ b, qty: q });
        else m.set(k, [{ b, qty: q }]);
      }
    }
    return m;
  });
