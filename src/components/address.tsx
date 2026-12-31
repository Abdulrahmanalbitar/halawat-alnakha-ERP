import { Field, Input } from './ui';
import { PLACE, oddPiece } from '../lib/einvoice/paper';
import { normalizeDigits } from '../lib/num';

const PIECES = ['street', 'building', 'postal', 'plot'] as const;
type Pieces = Partial<Record<(typeof PIECES)[number], string>>;
/** The pieces of a national address that stand beside the city and the district. The additional number is the only one that may be missing. */
export const AddressFields = ({
  value,
  onChange,
  className,
}: {
  value: Pieces;
  onChange: (x: Pieces) => void;
  className?: string;
}) =>
  PIECES.map(k => (
    <Field
      key={k}
      label={PLACE[k]}
      className={className}
      error={k === 'street' ? undefined : oddPiece(k, value[k])}
      hint={k === 'plot' ? 'اختياري' : undefined}
    >
      {k === 'street' ? (
        <Input value={value.street ?? ''} onChange={e => onChange({ street: e.target.value })} />
      ) : (
        <Input
          dir="ltr"
          className="text-right"
          inputMode="numeric"
          value={value[k] ?? ''}
          onChange={e => onChange({ [k]: normalizeDigits(e.target.value).trim() })}
        />
      )}
    </Field>
  ));
