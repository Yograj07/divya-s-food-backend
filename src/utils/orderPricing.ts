import { AppError } from "./AppError.js";

export const SHIPPING_CHARGE = 0;
export const FREE_SHIPPING_THRESHOLD =0;

export interface OrderPricingItem {
  productId: number;
  quantity: number;
  unitPrice: number;
  codCharge: number;
}

export interface OrderTotals {
  subtotal: number;
  shipping: number;
  grandTotal: number;
}

export const calculateOrderTotals = (
  items: OrderPricingItem[],
  paymentMethod: "ONLINE" | "COD",
): OrderTotals => {
  if (items.length === 0) {
    throw new AppError("Cannot calculate totals for an empty order.", 400);
  }

  const subtotal = items.reduce((total, item) => {
    return total + item.unitPrice * item.quantity;
  }, 0);

  const codShipping =
    paymentMethod === "COD"
      ? Array.from(
          new Map(
            items.map((item) => [item.productId, item.codCharge]),
          ).values(),
        ).reduce((total, charge) => total + charge, 0)
      : 0;

  const shipping =
    subtotal >= FREE_SHIPPING_THRESHOLD
      ? codShipping
      : SHIPPING_CHARGE + codShipping;

  const grandTotal = subtotal + shipping;

  return {
    subtotal,
    shipping,
    grandTotal,
  };
};
