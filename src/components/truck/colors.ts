/** Colours of a pallet by the days its goods have left. */
export const EXPIRY_BANDS = [
  { max: 30, color: '#C83A3A', label: 'حتى 30 يوماً' },
  { max: 60, color: '#D98A1C', label: 'حتى 60 يوماً' },
  { max: 90, color: '#C9A227', label: 'حتى 90 يوماً' },
  { max: Infinity, color: '#22A38C', label: 'أكثر من 90 يوماً' },
  /** Goods whose date nobody has written yet. */
  { max: NaN, color: '#9A93A1', label: 'بدون تاريخ' },
];
export const expiryBand = (days?: number) => (days === undefined ? EXPIRY_BANDS.at(-1)! : EXPIRY_BANDS.find(b => days <= b.max)!);
export const expColor = (days?: number) => expiryBand(days).color;
