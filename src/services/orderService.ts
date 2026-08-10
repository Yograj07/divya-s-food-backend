import { randomUUID } from "node:crypto";

import type { CreateOrderInput } from "../schemas/orderSchema.js";
import {
  createOrder,
  findActivePackById,
  findOrderConfirmationById,
} from "../repositories/orderRepository.js";
import { AppError } from "../utils/AppError.js";

const SHIPPING_CHARGE = 50;
const FREE_SHIPPING_THRESHOLD = 999;

const generateOrderNumber = (): string => {
  const timestamp = Date.now().toString();

  return `DF-${timestamp}`;
};

const generateTrackingId = (): string => {
  return `DFT-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
};

export const createNewOrder = async (input: CreateOrderInput) => {
  const pack = await findActivePackById(input.packId);

  if (!pack) {
    throw new AppError("Selected product pack is not available.", 400);
  }

  const unitPrice = Number(pack.price);

  const subtotal = unitPrice * input.quantity;

  const shipping = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_CHARGE;

  const grandTotal = subtotal + shipping;

  const order = await createOrder({
    orderNumber: generateOrderNumber(),
    trackingId: generateTrackingId(),

    address: input.address,

    subtotal,
    shipping,
    grandTotal,
    currency: "INR",

    packId: pack.id,
    productId: pack.product.id,

    productName: pack.product.name,
    packName: pack.name,
    weight: pack.weight,

    quantity: input.quantity,
    unitPrice,
  });

  return order;
};

export const getOrderConfirmation = async (orderId: string) => {
  const order = await findOrderConfirmationById(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  if (order.paymentStatus !== "PAID") {
    throw new AppError("Order payment has not been confirmed.", 400);
  }

  return {
    id: order.id,
    orderNumber: order.orderNumber,
    trackingId: order.trackingId,
    subtotal: Number(order.subtotal),
    shipping: Number(order.shipping),
    grandTotal: Number(order.grandTotal),
    currency: order.currency,
    status: order.status,
    paymentStatus: order.paymentStatus,
    createdAt: order.createdAt,
    address: order.address,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      packId: item.packId,
      productName: item.productName,
      packName: item.packName,
      weight: item.weight,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
      subtotal: Number(item.subtotal),
    })),
  };
};
