import { Field, Input } from '../../components/ui';
import { rightNow } from '../../lib/shipments';

/** A day and an hour kept as one value, such as 2027-01-14T10:30. `past` is for things that already happened. */
export function When({
  label,
  value,
  onChange,
  past,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  past?: boolean;
  hint?: string;
}) {
  const [date, time] = value.split('T'),
    early = past && value > rightNow();
  return (
    <>
      <Field label={label} error={early ? 'هذا الوقت لم يأتِ بعد' : undefined} hint={hint}>
        <Input
          type="date"
          max={past ? rightNow().slice(0, 10) : undefined}
          value={date}
          onChange={e => e.target.value && onChange(`${e.target.value}T${time}`)}
        />
      </Field>
      <Field label="الساعة">
        <Input type="time" value={time} onChange={e => e.target.value && onChange(`${date}T${e.target.value}`)} />
      </Field>
    </>
  );
}
