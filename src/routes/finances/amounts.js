export const amountPattern = /^(?:\d+(?:[.,]\d{1,2})?|[.,]\d{1,2})$/;

export function parseExpenseAmount(value) {
  if (!amountPattern.test(value)) return null;

  const [whole, fraction = ""] = value.split(/[.,]/);
  const cents = BigInt(whole + fraction.padEnd(2, "0"));
  const amount = Number(value.replace(",", "."));
  const scaled = amount * 100;

  // Match the backend's Double-to-long conversion before previewing or submitting.
  if (cents === 0n || scaled >= 2 ** 63 || BigInt(Math.round(scaled)) !== cents || Number(cents) / 100 !== amount) {
    return null;
  }
  return { amount, cents };
}

export function shareCents(amount) {
  return BigInt(Math.round(amount * 100));
}

export function previewSplit(cents, count) {
  if (!count) return [];
  const size = BigInt(count);
  const base = cents / size;
  const remainder = cents % size;
  return Array.from({ length: count }, (_, index) => base + (BigInt(index) < remainder ? 1n : 0n));
}

export function formatCents(cents) {
  const whole = (cents / 100n).toLocaleString("en-CH");
  const fraction = (cents % 100n).toString().padStart(2, "0");
  return `CHF ${whole}.${fraction}`;
}

const amountFormatter = new Intl.NumberFormat("en-CH", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatAmount(amount) {
  return `CHF ${amountFormatter.format(amount)}`;
}
