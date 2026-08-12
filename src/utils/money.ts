import { AppError } from "./AppError.js";

export const toMinorUnits = (amount: string | number): number => {
  const value = String(amount).trim();

  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new AppError("Invalid monetary amount.", 400);
  }

  const [whole, fraction = ""] = value.split(".");

  const paddedFraction = fraction.padEnd(2, "0");

  const minorUnits = BigInt(whole) * 100n + BigInt(paddedFraction);

  if (minorUnits > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError("Monetary amount is too large.", 400);
  }

  return Number(minorUnits);
};
