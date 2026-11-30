// Single server-side fee policy. Applies to sandbox settlement only until audit.
export const MARKET_FEE_BPS = 100;
export function marketFee(amount) {
  if (typeof amount !== "bigint" || amount < 0n) throw new TypeError("Invalid fee amount");
  return amount * BigInt(MARKET_FEE_BPS) / 10000n;
}
