import { randomUUID } from "node:crypto";

import type { CreateOrderInput } from "../schemas/orderSchema.js";

import {
  createOrder,
  findActivePackById,
  findOrderConfirmationById,
  findOrderForPaymentRetry,
} from "../repositories/orderRepository.js";

import { AppError } from "../utils/AppError.js";

const SHIPPING_CHARGE = 50;
const FREE_SHIPPING_THRESHOLD = 999;

// ==========================================
// ORDER NUMBER
// ==========================================

const generateOrderNumber = (): string => {
  const timestamp = Date.now().toString();

  return `DF-${timestamp}`;
};

// ==========================================
// TRACKING ID
// ==========================================

const generateTrackingId = (): string => {
  return `DFT-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
};

// ==========================================
// NORMALIZE OPTIONAL STRING
// ==========================================

const normalizeOptionalString = (value?: string | null) => {
  return value?.trim() || "";
};

// ==========================================
// CHECK WHETHER EXISTING ORDER MATCHES
// ==========================================

const isSameCheckout = (input: {
  order: NonNullable<Awaited<ReturnType<typeof findOrderForPaymentRetry>>>;

  packId: number;
  quantity: number;

  address: CreateOrderInput["address"];
}) => {
  const { order, packId, quantity, address } = input;

  const item = order.items[0];

  if (!item) {
    return false;
  }

  // ------------------------------------------
  // Product / pack / quantity
  // ------------------------------------------

  if (item.packId !== packId) {
    return false;
  }

  if (item.quantity !== quantity) {
    return false;
  }

  // ------------------------------------------
  // Address
  // ------------------------------------------

  const existingAddress = order.address;

  if (
    existingAddress.fullName !== address.fullName ||
    existingAddress.phone !== address.phone ||
    existingAddress.email !== address.email ||
    existingAddress.addressLine1 !== address.addressLine1 ||
    normalizeOptionalString(existingAddress.addressLine2) !==
      normalizeOptionalString(address.addressLine2) ||
    existingAddress.city !== address.city ||
    existingAddress.state !== address.state ||
    existingAddress.pinCode !== address.pinCode ||
    normalizeOptionalString(existingAddress.landmark) !==
      normalizeOptionalString(address.landmark)
  ) {
    return false;
  }

  return true;
};

// ==========================================
// CREATE OR REUSE ORDER
// ==========================================

export const createNewOrder = async (input: CreateOrderInput) => {
  // ==========================================
  // 1. RETRY EXISTING ORDER
  // ==========================================

  if (input.orderId) {
    const existingOrder = await findOrderForPaymentRetry(input.orderId);

    if (!existingOrder) {
      throw new AppError("Existing order not found.", 404);
    }

    // ------------------------------------------
    // Already paid
    // ------------------------------------------

    if (existingOrder.paymentStatus === "PAID") {
      throw new AppError("This order has already been paid.", 400);
    }

    // ------------------------------------------
    // Order must still be received
    // ------------------------------------------

    if (existingOrder.status !== "ORDER_RECEIVED") {
      throw new AppError(
        "This order is no longer available for payment retry.",
        400,
      );
    }

    // ------------------------------------------
    // Payment retry must be pending/created
    // ------------------------------------------
    //
    // We intentionally support the abandoned
    // checkout case first.
    //
    // If Razorpay has already marked a payment
    // as FAILED, we will handle that as a separate
    // retry case after this flow is verified.
    //

    if (
      existingOrder.payment &&
      existingOrder.payment.status !== "CREATED" &&
      existingOrder.payment.status !== "PENDING"
    ) {
      throw new AppError("This order is not available for payment retry.", 400);
    }

    // ------------------------------------------
    // Verify checkout data
    // ------------------------------------------

    const matches = isSameCheckout({
      order: existingOrder,
      packId: input.packId,
      quantity: input.quantity,
      address: input.address,
    });

    if (!matches) {
      throw new AppError(
        "The existing order does not match the current checkout details.",
        409,
      );
    }

    // ------------------------------------------
    // Reuse existing order
    // ------------------------------------------

    return existingOrder;
  }

  // ==========================================
  // 2. CREATE NEW ORDER
  // ==========================================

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

// ==========================================
// ORDER CONFIRMATION
// ==========================================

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
