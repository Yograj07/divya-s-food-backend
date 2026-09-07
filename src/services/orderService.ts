import { randomUUID } from "node:crypto";

import type {
  CreateOrderInput,
  TrackOrderInput,
} from "../schemas/orderSchema.js";

import {
  createOrder,
  findActivePacksByIds,
  findOrderConfirmationById,
  findOrderForPaymentRetry,
  findOrdersForTracking,
} from "../repositories/orderRepository.js";

import {
  findShipmentByTrackingId,
} from "../repositories/shipmentRepository.js";

import { calculateOrderTotals } from "../utils/orderPricing.js";
import { AppError } from "../utils/AppError.js";
import { getLiveShipmentTrackingForCustomer } from "./shipmentService.js";

// ==========================================
// ORDER NUMBER
// ==========================================

const generateOrderNumber = (): string => {
  const randomSuffix = randomUUID()
    .replace(/-/g, "")
    .slice(0, 11)
    .toUpperCase();
  return `DF-${randomSuffix}`;
};



// ==========================================
// TRACKING ID
// ==========================================

const generateTrackingId = (): string => {
  return `DFT-${randomUUID()
    .replace(/-/g, "")
    .slice(0, 12)
    .toUpperCase()}`;
};

// ==========================================
// NORMALIZE OPTIONAL STRING
// ==========================================

const normalizeOptionalString = (
  value?: string | null,
) => {
  return value?.trim() || "";
};

// ==========================================
// NORMALIZE ORDER ITEMS
// ==========================================

const normalizeOrderItems = (
  items: Array<{
    packId: number;
    quantity: number;
  }>,
) => {
  return [...items].sort(
    (a, b) => a.packId - b.packId,
  );
};

// ==========================================
// CHECK WHETHER EXISTING ORDER MATCHES
// ==========================================

const isSameCheckout = (input: {
  order: NonNullable<
    Awaited<
      ReturnType<typeof findOrderForPaymentRetry>
    >
  >;

  items: CreateOrderInput["items"];

  address: CreateOrderInput["address"];
}) => {
  const {
    order,
    items,
    address,
  } = input;

  const existingItems =
    normalizeOrderItems(
      order.items.map((item) => ({
        packId: item.packId,
        quantity: item.quantity,
      })),
    );

  const incomingItems =
    normalizeOrderItems(
      items.map((item) => ({
        packId: item.packId,
        quantity: item.quantity,
      })),
    );

  if (
    existingItems.length !==
    incomingItems.length
  ) {
    return false;
  }

  for (
    let index = 0;
    index < existingItems.length;
    index += 1
  ) {
    const existingItem =
      existingItems[index];

    const incomingItem =
      incomingItems[index];

    if (
      existingItem.packId !==
        incomingItem.packId ||
      existingItem.quantity !==
        incomingItem.quantity
    ) {
      return false;
    }
  }

  const existingAddress =
    order.address;

  if (
    existingAddress.fullName !==
      address.fullName ||
    existingAddress.phone !==
      address.phone ||
    existingAddress.email !==
      address.email ||
    existingAddress.addressLine1 !==
      address.addressLine1 ||
    normalizeOptionalString(
      existingAddress.addressLine2,
    ) !==
      normalizeOptionalString(
        address.addressLine2,
      ) ||
    existingAddress.city !==
      address.city ||
    existingAddress.state !==
      address.state ||
    existingAddress.pinCode !==
      address.pinCode ||
    normalizeOptionalString(
      existingAddress.landmark,
    ) !==
      normalizeOptionalString(
        address.landmark,
      )
  ) {
    return false;
  }

  return true;
};

// ==========================================
// CREATE OR REUSE ORDER
// ==========================================

export const createNewOrder = async (
  input: CreateOrderInput,
) => {
  // ==========================================
  // 1. EXISTING ORDER / ONLINE RETRY
  // ==========================================

  if (input.orderId) {
    // Schema already prevents COD from reaching
    // this path.
    if (input.paymentMethod !== "ONLINE") {
      throw new AppError(
        "COD orders cannot reuse an existing order.",
        409,
      );
    }

    const existingOrder =
      await findOrderForPaymentRetry(
        input.orderId,
      );

    if (!existingOrder) {
      throw new AppError(
        "Existing order not found.",
        404,
      );
    }

    if (
      existingOrder.payment &&
      existingOrder.payment.method !==
        "ONLINE"
    ) {
      throw new AppError(
        "The existing order is not an online payment order.",
        409,
      );
    }

    // ------------------------------------------
    // Already paid
    // ------------------------------------------

    if (
      existingOrder.paymentStatus ===
      "PAID"
    ) {
      throw new AppError(
        "This order has already been paid.",
        409,
      );
    }

    // ------------------------------------------
    // Correct order state
    // ------------------------------------------

    if (
      existingOrder.status !==
      "ORDER_RECEIVED"
    ) {
      throw new AppError(
        "This order is no longer available for payment retry.",
        409,
      );
    }

    // ------------------------------------------
    // Payment must exist
    // ------------------------------------------

    if (!existingOrder.payment) {
      throw new AppError(
        "Online payment record is missing for this order.",
        409,
      );
    }

    // ------------------------------------------
    // Retryable payment state
    // ------------------------------------------

    if (
      existingOrder.payment.status !==
        "CREATED" &&
      existingOrder.payment.status !==
        "FAILED"
    ) {
      throw new AppError(
        "This order is not available for payment retry.",
        409,
      );
    }

    // ------------------------------------------
    // Verify checkout data
    // ------------------------------------------

    const matches =
      isSameCheckout({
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

    return {
      ...existingOrder,
      paymentMethod: input.paymentMethod,
    };
  }

  // ==========================================
  // 2. LOAD ACTIVE PACKS
  // ==========================================

  const requestedPackIds =
    input.items.map(
      (item) => item.packId,
    );

  const packs =
    await findActivePacksByIds(
      requestedPackIds,
    );

  // ==========================================
  // 3. VERIFY ALL PACKS
  // ==========================================

  if (
    packs.length !==
    requestedPackIds.length
  ) {
    throw new AppError(
      "One or more selected product packs are not available.",
      409,
    );
  }

  // ==========================================
  // 4. BUILD ORDER ITEMS
  // ==========================================

  const orderItems =
    input.items.map((inputItem) => {
      const pack = packs.find(
        (item) =>
          item.id ===
          inputItem.packId,
      );

      if (!pack) {
        throw new AppError(
          "Selected product pack is not available.",
          409,
        );
      }

      if (!pack.product.isActive) {
        throw new AppError(
          "The selected product is no longer available.",
          409,
        );
      }

      const unitPrice =
        Number(pack.price);

      const itemSubtotal =
        unitPrice *
        inputItem.quantity;

      return {
        productId:
          pack.product.id,

        packId: pack.id,

        productName:
          pack.product.name,

        packName: pack.name,

        weight: pack.weight,

        quantity:
          inputItem.quantity,

        unitPrice,

        codCharge:
          Number(pack.product.codCharge),
        subtotal:
          itemSubtotal,
      };
    });

  // ==========================================
  // 5. SERVER-SIDE TOTALS
  // ==========================================

  const totals =
    calculateOrderTotals(
      orderItems.map((item) => ({
        productId:
          item.productId,

        quantity:
          item.quantity,

        unitPrice:
          item.unitPrice,

        codCharge:
          item.codCharge,
      })),
      input.paymentMethod,
    );

  // ==========================================
  // 6. CREATE ORDER
  // ==========================================

  const order = await createOrder({
    orderNumber:
      generateOrderNumber(),

    trackingId:
      generateTrackingId(),

    address:
      input.address,

    subtotal:
      totals.subtotal,

    shipping:
      totals.shipping,

    grandTotal:
      totals.grandTotal,

    currency: "INR",

    paymentMethod:
      input.paymentMethod,

    items:
      orderItems,
  });

  return {
    ...order,
    paymentMethod: input.paymentMethod,
  };
};

// ==========================================
// ORDER CONFIRMATION
// ==========================================

export const getOrderConfirmation = async (
  orderId: string,
) => {
  if (!orderId || !orderId.trim()) {
    throw new AppError(
      "Order not found.",
      404,
    );
  }

  const order =
    await findOrderConfirmationById(
      orderId,
    );

  if (!order) {
    throw new AppError(
      "Order not found.",
      404,
    );
  }

  // ==========================================
  // PAYMENT METHOD
  // ==========================================

  const paymentMethod =
    order.payment?.method;

  // ==========================================
  // PAYMENT RECORD IS REQUIRED
  // ==========================================

  if (!order.payment) {
    throw new AppError(
      "Order payment information is missing.",
      400,
    );
  }

  // ==========================================
  // ONLINE PAYMENT
  // ==========================================
  //
  // Online orders are only confirmed after
  // Razorpay successfully verifies payment.
  //
  // ==========================================

  if (paymentMethod === "ONLINE") {
    if (
      order.paymentStatus !== "PAID" ||
      order.payment.status !== "PAID"
    ) {
      throw new AppError(
        "Order payment has not been confirmed.",
        400,
      );
    }
  }

  // ==========================================
  // COD PAYMENT
  // ==========================================
  //
  // COD orders are valid with:
  //
  // payment.method = COD
  // payment.status = PENDING
  // order.paymentStatus = PENDING
  //
  // The customer pays when the order is delivered.
  //
  // ==========================================

  else if (paymentMethod === "COD") {
    if (
      order.paymentStatus !== "PENDING" &&
      order.paymentStatus !== "PAID"
    ) {
      throw new AppError(
        "COD order is not in a valid payment state.",
        400,
      );
    }
  }

  // ==========================================
  // UNKNOWN PAYMENT METHOD
  // ==========================================

  else {
    throw new AppError(
      "Order has an unsupported payment method.",
      400,
    );
  }

  // ==========================================
  // RESPONSE
  // ==========================================

  return {
    id: order.id,

    orderNumber:
      order.orderNumber,

    trackingId:
      order.trackingId,

    subtotal:
      Number(order.subtotal),

    shipping:
      Number(order.shipping),

    grandTotal:
      Number(order.grandTotal),

    currency:
      order.currency,

    status:
      order.status,

    paymentStatus:
      order.paymentStatus,

    paymentMethod:
      paymentMethod,

    createdAt:
      order.createdAt,

    address:
      order.address,

    items:
      order.items.map(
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
  };
};

// ==========================================
// PII MASKING HELPERS FOR PUBLIC TRACKING
// ==========================================

const maskCustomerName = (name: string): string => {
  const trimmed = name.trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s+/);
  return parts
    .map((part) => {
      if (part.length <= 2) return part[0] + "*";
      return part[0] + "*".repeat(part.length - 2) + part[part.length - 1];
    })
    .join(" ");
};

const maskPinCode = (pinCode: string): string => {
  const trimmed = pinCode.trim();
  if (trimmed.length <= 2) return "**";
  return "*".repeat(trimmed.length - 2) + trimmed.slice(-2);
};

// ==========================================
// TRACK ORDER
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

  return Promise.all(
    orders.map(async (order) => {
      // ==========================================
      // FIND SHIPMENT
      // ==========================================

      const shipment =
        await findShipmentByTrackingId(
          order.trackingId,
        );

      let liveTracking = null;

      if (shipment?.awbNumber) {
        try {
          liveTracking = await getLiveShipmentTrackingForCustomer(order.trackingId);
        } catch (error) {
          console.error("Customer tracking provider request failed:", error);
          throw new AppError(
            "Tracking is temporarily unavailable. Please try again shortly.",
            503,
          );
        }
      }

      return {
        id: order.id,

        orderNumber:
          order.orderNumber,

        trackingId:
          order.trackingId,

        status:
          order.status,

        paymentStatus:
          order.paymentStatus,

        paymentMethod:
          order.payment?.method ?? (order.paymentStatus === "PAID" ? "ONLINE" : "COD"),

        payment: order.payment
          ? {
              method: order.payment.method,
              status: order.payment.status,
              paidAt: order.payment.paidAt,
            }
          : null,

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
            maskCustomerName(order.address.fullName),

          addressLine1:
            "*** masked ***",

          addressLine2:
            order.address.addressLine2 ? "*** masked ***" : null,

          city:
            order.address.city,

          state:
            order.address.state,

          pinCode:
            maskPinCode(order.address.pinCode),

          landmark:
            order.address.landmark ? "*** masked ***" : null,
        },


        items:
          order.items.map(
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

        // ==========================================
        // SHIPMENT
        // ==========================================

        shipment: shipment
          ? {
              id:
                shipment.id,

              provider:
                shipment.provider,

              environment:
                shipment.environment,

              status:
                shipment.status,

              providerStatus:
                shipment.providerStatus,

              courierId:
                shipment.courierId,

              courierName:
                shipment.courierName,

              awbNumber:
                shipment.awbNumber,

              trackingUrl:
                shipment.trackingUrl ??
                (shipment.provider === "SHADOWFAX" && shipment.awbNumber
                  ? `https://tracker.shadowfax.in/#/track?awb=${encodeURIComponent(shipment.awbNumber)}`
                  : null),

              labelUrl:
                shipment.labelUrl,

              bookedAt:
                shipment.bookedAt,

              pickupAt:
                shipment.pickupAt,

              pickedUpAt:
                shipment.pickedUpAt,

              deliveredAt:
                shipment.deliveredAt,

              cancelledAt:
                shipment.cancelledAt,

              statusHistory:
                shipment.statusHistory.map(
                  (history) => ({
                    id:
                      history.id,

                    status:
                      history.status,

                    providerStatus:
                      history.providerStatus,

                    note:
                      history.note,

                    createdAt:
                      history.createdAt,
                  }),
                ),
            }
          : null,

        liveTracking,
      };
    }),
  );
};
