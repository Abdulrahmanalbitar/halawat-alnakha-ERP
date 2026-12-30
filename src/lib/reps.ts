import type { Rep } from '../data/types';
import { CITIES } from '../data/geo/cities';

const COLORS = ['#6C3FC5', '#E0A645', '#2F64C9', '#14855A', '#C83A3A', '#985F8E', '#0E8C8C', '#7A5C3E'];
/** Two letters that stand for a name on small round badges. */
export const monogram = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => (/^\d+$/.test(w) ? w : (w.replace(/^ال/, '')[0] ?? '')))
    .join('') || 'م';
/** A rep with the usual rules of the plan, before anyone fills in the name and the target. */
export const blankRep = (n: number): Rep => ({
  id: '',
  employeeId: '',
  name: '',
  vehicleId: '',
  territory: '',
  phone: '',
  target: 0,
  online: false,
  lat: CITIES['الرياض'][0],
  lon: CITIES['الرياض'][1],
  color: COLORS[n % COLORS.length],
  avatar: '',
  sector: '',
  weeklyVisits: 60,
  newAccounts: 8,
  commissionPct: 2,
});
