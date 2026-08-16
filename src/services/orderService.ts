import { randomUUID } from "node:crypto";

import type { CreateOrderInput, TrackOrderInput } from "../schemas/orderSchema.js";

import {
  createOrder,
  findActivePacksByIds,
  findOrderConfirmationById,
  findOrderForPaymentRetry,
  findOrdersForTracking,
  findActivePackById,
} from "../repositories/orderRepository.js";

import { calculateOrderTotals } from "../utils/orderPricing.js";

import { AppError } from "../utils/AppError.js";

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
// NORMALIZE ORDER ITEMS
// ==========================================
//
// Sort by packId so that:
//
// [pack 1, pack 4]
//
// and:
//
// [pack 4, pack 1]
//
// are considered the same cart.
//

const normalizeOrderItems = (
  items: Array<{
    packId: number;
    quantity: number;
  }>,
) => {
  return [...items].sort((a, b) => a.packId - b.packId);
};

// ==========================================
// CHECK WHETHER EXISTING ORDER MATCHES
// ==========================================

const isSameCheckout = (input: {
  order: NonNullable<Awaited<ReturnType<typeof findOrderForPaymentRetry>>>;

  items: CreateOrderInput["items"];

  address: CreateOrderInput["address"];
}) => {
  const { order, items, address } = input;

  // ========================================
  // ITEMS
  // ========================================

  const existingItems = normalizeOrderItems(
    order.items.map((item) => ({
      packId: item.packId,
      quantity: item.quantity,
    })),
  );

  const incomingItems = normalizeOrderItems(
    items.map((item) => ({
      packId: item.packId,
      quantity: item.quantity,
    })),
  );

  if (existingItems.length !== incomingItems.length) {
    return false;
  }

  for (let index = 0; index < existingItems.length; index += 1) {
    const existingItem = existingItems[index];
    const incomingItem = incomingItems[index];

    if (
      existingItem.packId !== incomingItem.packId ||
      existingItem.quantity !== incomingItem.quantity
    ) {
      return false;
    }
  }

  // ========================================
  // ADDRESS
  // ========================================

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
    // Payment must be retryable
    // ------------------------------------------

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
      items: input.items,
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
  // 2. LOAD ALL ACTIVE PACKS
  // ==========================================

  const requestedPackIds = input.items.map((item) => item.packId);

  const packs = await findActivePacksByIds(requestedPackIds);

  // ==========================================
  // 3. VERIFY ALL PACKS EXIST
  // ==========================================

  if (packs.length !== requestedPackIds.length) {
    throw new AppError(
      "One or more selected product packs are not available.",
      400,
    );
  }

  // ==========================================
  // 4. BUILD ORDER ITEMS
  // ==========================================

  const orderItems = input.items.map((inputItem) => {
    const pack = packs.find((item) => item.id === inputItem.packId);

    if (!pack) {
      throw new AppError("Selected product pack is not available.", 400);
    }

    const unitPrice = Number(pack.price);

    const itemSubtotal = unitPrice * inputItem.quantity;

    return {
      productId: pack.product.id,
      packId: pack.id,

      productName: pack.product.name,
      packName: pack.name,
      weight: pack.weight,

      quantity: inputItem.quantity,

      unitPrice,

      subtotal: itemSubtotal,
    };
  });

  // ==========================================
  // 5. CALCULATE ORDER TOTALS
  // ==========================================

  const totals = calculateOrderTotals(
    orderItems.map((item) => ({
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
  );

  // ==========================================
  // 6. CREATE ORDER
  // ==========================================

  const order = await createOrder({
    orderNumber: generateOrderNumber(),

    trackingId: generateTrackingId(),

    address: input.address,

    subtotal: totals.subtotal,
    shipping: totals.shipping,
    grandTotal: totals.grandTotal,

    currency: "INR",

    items: orderItems,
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
// ==========================================
// ORDER TRACKING
// ==========================================

export const trackOrder = async (
  input: TrackOrderInput,
) => {
  const orders =
    await findOrdersForTracking(input);

  if (orders.length === 0) {
    throw new AppError(
      "No order found with the provided details.",
      404,
    );
  }

  return orders.map((order) => ({
    id: order.id,

    orderNumber:
      order.orderNumber,

    trackingId:
      order.trackingId,

    status:
      order.status,

    createdAt:
      order.createdAt,

    updatedAt:
      order.updatedAt,

    subtotal:
      Number(order.subtotal),

    shipping:
      Number(order.shipping),

    grandTotal:
      Number(order.grandTotal),

    currency:
      order.currency,

    address: {
      fullName:
        order.address.fullName,

      addressLine1:
        order.address.addressLine1,

      addressLine2:
        order.address.addressLine2,

      city:
        order.address.city,

      state:
        order.address.state,

      pinCode:
        order.address.pinCode,

      landmark:
        order.address.landmark,
    },

    items: order.items.map(
      (item) => ({
        id: item.id,

        productId:
          item.productId,

        packId:
          item.packId,

        productName:
          item.productName,

        packName:
          item.packName,

        weight:
          item.weight,

        quantity:
          item.quantity,

        unitPrice:
          Number(item.unitPrice),

        subtotal:
          Number(item.subtotal),
      }),
    ),

    statusHistory:
      order.statusHistory.map(
        (history) => ({
          id: history.id,

          status:
            history.status,

          note:
            history.note,

          createdAt:
            history.createdAt,
        }),
      ),
  }));
};