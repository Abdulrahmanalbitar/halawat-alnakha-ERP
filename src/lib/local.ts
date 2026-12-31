// Small things kept on this device. Storage can be blocked (a sandboxed preview, a private window) or full: reads then find nothing
// and writes answer false.
export const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
};
