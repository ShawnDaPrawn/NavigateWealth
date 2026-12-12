/** Equal shares that add up to exactly 100: the last heir takes what rounding leaves. */
export function equalShares(count: number): number[] {
  if (count <= 0) return [];
  const each = Math.floor(10000 / count) / 100;
  const shares = Array.from({ length: count }, () => each);
  shares[count - 1] = Number((100 - each * (count - 1)).toFixed(2));
  return shares;
}
