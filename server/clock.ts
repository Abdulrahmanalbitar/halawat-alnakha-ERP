/** The company works in Riyadh, wherever the machine stands. This module is loaded first, before any other reads the date. */
process.env.TZ = 'Asia/Riyadh';

import { pad } from '../src/lib/num';

const at = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}T${pad(d.getHours(), 2)}:${pad(d.getMinutes(), 2)}`;
/** Date and time as the books write them, such as 2027-01-14T10:30. */
export const now = () => at(new Date());
export const stamp = (ms: number) => at(new Date(ms));
