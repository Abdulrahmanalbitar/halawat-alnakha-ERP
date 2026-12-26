// Deterministic Park–Miller generator so the demo data is identical on every load.
export function makeRng(seed = 20261226) {
  let x = seed % 2147483647;
  if (x <= 0) x += 2147483646;
  const next = () => (x = (x * 48271) % 2147483647) / 2147483647;
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
    float: (min: number, max: number) => min + next() * (max - min),
    weighted: <T>(items: readonly T[], weights: readonly number[]): T => {
      const total = weights.reduce((a, b) => a + b, 0);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    },
    hex: (len: number) => Array.from({ length: len }, () => Math.floor(next() * 16).toString(16)).join(''),
  };
}
export type Rng = ReturnType<typeof makeRng>;
