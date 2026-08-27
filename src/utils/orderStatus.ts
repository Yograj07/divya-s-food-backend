import type { AdminOrderStatus } from "../types/order.js";

export const allowedOrderTransitions: Record<
  AdminOrderStatus,
  AdminOrderStatus[]
> = {
  ORDER_RECEIVED: ["PAYMENT_CONFIRMED"],

  PAYMENT_CONFIRMED: ["PACKED"],

  PACKED: ["OUT_FOR_DELIVERY"],

  OUT_FOR_DELIVERY: ["DELIVERED"],

  DELIVERED: [],

  CANCELLED: [],
};

export const isValidOrderStatusTransition = (
  currentStatus: AdminOrderStatus,
  nextStatus: AdminOrderStatus,
  paymentMethod: "ONLINE" | "COD" = "ONLINE",
) => {
  if (paymentMethod === "COD" && currentStatus === "ORDER_RECEIVED") {
    return nextStatus === "PACKED";
  }

  return allowedOrderTransitions[currentStatus].includes(nextStatus);
};
