import crypto from "node:crypto";

import { env } from "../config/env.js";
import { razorpay } from "../config/razorpay.js";

import type { RazorpayWebhookPayload } from "../schemas/webhookSchema.js";

import {
  createPayment,
  findOrderById,
  findPaymentByRazorpayOrderId,
  findPaymentByRazorpayPaymentId,
  markPaymentAsPaid,
  markPaymentAsPaidFromWebhook,
  markPaymentAsFailedFromWebhook,
  resetFailedPaymentForRetry,
} from "../repositories/paymentRepository.js";

import {
  markRefundFailedByRazorpayId,
  markRefundProcessedByRazorpayId,
} from "../repositories/refundRepository.js";

import {
  findWebhookEvent,
  recordWebhookEvent,
} from "../repositories/webhookRepository.js";

import { AppError } from "../utils/AppError.js";

// ==========================================
// CREATE / REUSE RAZORPAY ORDER
// ==========================================

export const createRazorpayOrder = async (orderId: string) => {
  const order = await findOrderById(orderId);

  if (!order) {
    throw new AppError("Order not found.", 404);
  }

  // ==========================================
  // ORDER MUST STILL BE RECEIVED
  // ==========================================

  if (order.status !== "ORDER_RECEIVED") {
    throw new AppError(
      `Payment cannot be initiated for an order in ${order.status} status.`,
      400,
    );
  }

  // ==========================================
  // ORDER ALREADY PAID
  // ==========================================

  if (order.paymentStatus === "PAID") {
    throw new AppError("Order has already been paid.", 400);
  }

  // ==========================================
  // ORDER ALREADY REFUNDED
  // ==========================================

  if (order.paymentStatus === "REFUNDED") {
    throw new AppError("This order has already been refunded.", 400);
  }

  // ==========================================
  // EXISTING PAYMENT
  // ==========================================

  if (order.payment) {
    // ------------------------------------------
    // EXISTING CREATED PAYMENT
    // ------------------------------------------
    //
    // Customer opened Razorpay but did not
    // complete the payment.
    //
    // Reuse the existing local payment and
    // Razorpay Order.
    //

    if (order.payment.status === "CREATED") {
      if (!order.payment.razorpayOrderId) {
        throw new AppError("Razorpay order ID is missing.", 500);
      }

      return {
        paymentId: order.payment.id,

        razorpayOrderId: order.payment.razorpayOrderId,

        amount: Number(order.payment.amount),

        currency: order.payment.currency,

        keyId: env.razorpayKeyId,
      };
    }

    // ------------------------------------------
    // PREVIOUS PAYMENT FAILED
    // ------------------------------------------
    //
    // IMPORTANT:
    //
    // A failed payment gets a NEW Razorpay
    // Order.
    //
    // This prevents an old payment.failed
    // webhook from interfering with the new
    // payment attempt.
    //

    if (order.payment.status === "FAILED") {
      const razorpayOrder = await razorpay.orders.create({
        amount: Number(order.grandTotal) * 100,

        currency: order.currency,

        receipt: order.orderNumber,
      });

      const payment = await resetFailedPaymentForRetry({
        paymentId: order.payment.id,

        razorpayOrderId: razorpayOrder.id,

        amount: Number(order.grandTotal),

        currency: order.currency,
      });

      return {
        paymentId: payment.id,

        razorpayOrderId: payment.razorpayOrderId,

        amount: Number(payment.amount),

        currency: payment.currency,

        keyId: env.razorpayKeyId,
      };
    }

    // ------------------------------------------
    // OTHER PAYMENT STATES
    // ------------------------------------------

    throw new AppError(
      `Payment cannot be initiated from ${order.payment.status} status.`,
      400,
    );
  }

  // ==========================================
  // FIRST PAYMENT ATTEMPT
  // ==========================================

  const razorpayOrder = await razorpay.orders.create({
    amount: Number(order.grandTotal) * 100,

    currency: order.currency,

    receipt: order.orderNumber,
  });

  const payment = await createPayment({
    orderId: order.id,

    razorpayOrderId: razorpayOrder.id,

    amount: Number(order.grandTotal),

    currency: order.currency,
  });

  return {
    paymentId: payment.id,

    razorpayOrderId: payment.razorpayOrderId,

    amount: Number(payment.amount),

    currency: payment.currency,

    keyId: env.razorpayKeyId,
  };
};

// ==========================================
// VERIFY RAZORPAY PAYMENT
// ==========================================

export const verifyRazorpayPayment = async (input: {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) => {
  // ==========================================
  // 1. FIND LOCAL PAYMENT
  // ==========================================

  const payment = await findPaymentByRazorpayOrderId(input.razorpayOrderId);

  if (!payment) {
    throw new AppError("Payment record not found.", 404);
  }

  // ==========================================
  // 2. PAYMENT ALREADY PAID
  // ==========================================

  if (payment.status === "PAID") {
    if (
      payment.razorpayPaymentId &&
      payment.razorpayPaymentId !== input.razorpayPaymentId
    ) {
      throw new AppError(
        "Payment has already been completed with a different payment ID.",
        409,
      );
    }

    return payment;
  }

  // ==========================================
  // 3. PAYMENT MUST STILL BE CREATED
  // ==========================================

  if (payment.status === "REFUNDED") {
    throw new AppError("Payment has already been refunded.", 409);
  }

  if (payment.status !== "CREATED") {
    throw new AppError(
      `Payment cannot be verified from ${payment.status} status.`,
      409,
    );
  }

  // ==========================================
  // 4. VERIFY PAYMENT ID CONSISTENCY
  // ==========================================

  if (
    payment.razorpayPaymentId &&
    payment.razorpayPaymentId !== input.razorpayPaymentId
  ) {
    throw new AppError("Payment ID does not match the local payment.", 400);
  }

  // ==========================================
  // 5. PREVENT PAYMENT ID REUSE
  // ==========================================

  const existingPayment = await findPaymentByRazorpayPaymentId(
    input.razorpayPaymentId,
  );

  if (existingPayment && existingPayment.id !== payment.id) {
    throw new AppError("Payment has already been processed.", 409);
  }

  // ==========================================
  // 6. VERIFY RAZORPAY SIGNATURE
  // ==========================================

  const generatedSignature = crypto
    .createHmac("sha256", env.razorpayKeySecret)
    .update(`${payment.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest("hex");

  const providedSignature = input.razorpaySignature;

  if (generatedSignature.length !== providedSignature.length) {
    throw new AppError("Invalid payment signature.", 400);
  }

  const signaturesMatch = crypto.timingSafeEqual(
    Buffer.from(generatedSignature, "utf8"),
    Buffer.from(providedSignature, "utf8"),
  );

  if (!signaturesMatch) {
    throw new AppError("Invalid payment signature.", 400);
  }

  // ==========================================
  // 7. FETCH AUTHORITATIVE PAYMENT
  //    FROM RAZORPAY
  // ==========================================

  let razorpayPayment;

  try {
    razorpayPayment = await razorpay.payments.fetch(input.razorpayPaymentId);
  } catch (error) {
    console.error("[PAYMENT] Failed to fetch payment from Razorpay:", error);

    throw new AppError("Unable to verify payment with Razorpay.", 502);
  }

  // ==========================================
  // 8. VERIFY PAYMENT ID
  // ==========================================

  if (razorpayPayment.id !== input.razorpayPaymentId) {
    throw new AppError("Razorpay payment ID does not match.", 400);
  }

  // ==========================================
  // 9. VERIFY RAZORPAY ORDER ID
  // ==========================================

  if (razorpayPayment.order_id !== payment.razorpayOrderId) {
    throw new AppError("Razorpay payment does not belong to this order.", 400);
  }

  // ==========================================
  // 10. VERIFY AMOUNT
  // ==========================================

  const expectedAmount = Math.round(Number(payment.amount) * 100);

  if (razorpayPayment.amount !== expectedAmount) {
    throw new AppError(
      "Razorpay payment amount does not match the local payment.",
      400,
    );
  }

  // ==========================================
  // 11. VERIFY CURRENCY
  // ==========================================

  if (razorpayPayment.currency !== payment.currency) {
    throw new AppError(
      "Razorpay payment currency does not match the local payment.",
      400,
    );
  }

  // ==========================================
  // 12. VERIFY CAPTURED STATUS
  // ==========================================

  if (razorpayPayment.status !== "captured") {
    throw new AppError(
      `Payment has not been captured. Current Razorpay status: ${razorpayPayment.status}.`,
      409,
    );
  }

  // ==========================================
  // 13. MARK LOCAL PAYMENT AS PAID
  // ==========================================

  return markPaymentAsPaid({
    paymentId: payment.id,

    razorpayPaymentId: input.razorpayPaymentId,

    razorpaySignature: input.razorpaySignature,
  });
};

// ==========================================
// PROCESS RAZORPAY WEBHOOK
// ==========================================

export const processRazorpayWebhook = async (
  rawBody: Buffer,
  signature: string | undefined,
  eventId: string | undefined,
) => {
  // ==========================================
  // 1. VERIFY WEBHOOK SIGNATURE
  // ==========================================

  if (!signature) {
    throw new AppError("Razorpay webhook signature is missing.", 400);
  }

  if (!eventId) {
    throw new AppError("Razorpay webhook event ID is missing.", 400);
  }

  const generatedSignature = crypto
    .createHmac("sha256", env.razorpayWebhookSecret)
    .update(rawBody)
    .digest("hex");

  const signaturesMatch =
    generatedSignature.length === signature.length &&
    crypto.timingSafeEqual(
      Buffer.from(generatedSignature),
      Buffer.from(signature),
    );

  if (!signaturesMatch) {
    throw new AppError("Invalid Razorpay webhook signature.", 400);
  }

  // ==========================================
  // 2. PARSE PAYLOAD
  // ==========================================

  let payload: RazorpayWebhookPayload;

  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new AppError("Invalid webhook payload.", 400);
  }

  // ==========================================
  // 3. WEBHOOK IDEMPOTENCY
  // ==========================================

  const existingEvent = await findWebhookEvent("razorpay", eventId);

  if (existingEvent) {
    return {
      processed: true,
      alreadyProcessed: true,
      duplicateEvent: true,
    };
  }

  // ==========================================
  // 4. REFUND WEBHOOKS
  // ==========================================

  if (
    payload.event === "refund.created" ||
    payload.event === "refund.processed" ||
    payload.event === "refund.failed"
  ) {
    const refundEntity = payload.payload.refund?.entity;

    const razorpayRefundId = refundEntity?.id;

    if (!razorpayRefundId) {
      throw new AppError("Webhook refund information is incomplete.", 400);
    }

    // ========================================
    // REFUND CREATED
    // ========================================

    if (payload.event === "refund.created") {
      await recordWebhookEvent({
        provider: "razorpay",

        eventId,

        event: payload.event,
      });

      return {
        processed: true,
        alreadyProcessed: false,
        duplicateEvent: false,
      };
    }

    // ========================================
    // REFUND PROCESSED
    // ========================================

    if (payload.event === "refund.processed") {
      const result = await markRefundProcessedByRazorpayId({
        razorpayRefundId,

        webhookProvider: "razorpay",

        webhookEventId: eventId,

        webhookEvent: payload.event,
      });

      if (!result) {
        throw new AppError("Local refund record not found.", 404);
      }

      return {
        processed: true,

        alreadyProcessed: result.alreadyProcessed,

        duplicateEvent: false,
      };
    }

    // ========================================
    // REFUND FAILED
    // ========================================

    if (payload.event === "refund.failed") {
      const result = await markRefundFailedByRazorpayId({
        razorpayRefundId,

        webhookProvider: "razorpay",

        webhookEventId: eventId,

        webhookEvent: payload.event,
      });

      if (!result) {
        throw new AppError("Local refund record not found.", 404);
      }

      return {
        processed: true,

        alreadyProcessed: result.alreadyProcessed ?? false,

        duplicateEvent: false,
      };
    }
  }

  // ==========================================
  // 5. PAYMENT WEBHOOK DATA
  // ==========================================

  const paymentEntity = payload.payload.payment?.entity;

  const razorpayPaymentId = paymentEntity?.id;

  const razorpayOrderId = paymentEntity?.order_id;

  // ==========================================
  // PAYMENT CAPTURED
  // ==========================================

  if (payload.event === "payment.captured") {
    if (!razorpayPaymentId || !razorpayOrderId) {
      throw new AppError("Webhook payment information is incomplete.", 400);
    }

    const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);

    // ----------------------------------------
    // UNKNOWN / OBSOLETE RAZORPAY ORDER
    // ----------------------------------------

    if (!payment) {
      await recordWebhookEvent({
        provider: "razorpay",

        eventId,

        event: payload.event,
      });

      return {
        processed: true,

        alreadyProcessed: false,

        duplicateEvent: false,

        ignored: true,

        reason: "Payment belongs to an unknown or obsolete Razorpay order.",
      };
    }

    // ----------------------------------------
    // VERIFY WEBHOOK AMOUNT
    // ----------------------------------------

    if (
      paymentEntity?.amount !== undefined &&
      paymentEntity.amount !== Math.round(Number(payment.amount) * 100)
    ) {
      throw new AppError(
        "Webhook payment amount does not match local payment.",
        400,
      );
    }

    // ----------------------------------------
    // VERIFY WEBHOOK CURRENCY
    // ----------------------------------------

    if (
      paymentEntity?.currency &&
      paymentEntity.currency !== payment.currency
    ) {
      throw new AppError(
        "Webhook payment currency does not match local payment.",
        400,
      );
    }

    const result = await markPaymentAsPaidFromWebhook({
      paymentId: payment.id,

      razorpayPaymentId,

      webhookProvider: "razorpay",

      webhookEventId: eventId,

      webhookEvent: payload.event,
    });

    // ----------------------------------------
    // DUPLICATE EVENT
    // ----------------------------------------

    if (result === null) {
      return {
        processed: true,

        alreadyProcessed: true,

        duplicateEvent: true,
      };
    }

    return {
      processed: true,

      alreadyProcessed: false,

      duplicateEvent: false,
    };
  }

  // ==========================================
  // PAYMENT FAILED
  // ==========================================

  if (payload.event === "payment.failed") {
    if (!razorpayPaymentId || !razorpayOrderId) {
      throw new AppError("Webhook payment information is incomplete.", 400);
    }

    const payment = await findPaymentByRazorpayOrderId(razorpayOrderId);

    // ----------------------------------------
    // UNKNOWN / OBSOLETE RAZORPAY ORDER
    // ----------------------------------------

    if (!payment) {
      await recordWebhookEvent({
        provider: "razorpay",

        eventId,

        event: payload.event,
      });

      return {
        processed: true,

        alreadyProcessed: false,

        duplicateEvent: false,

        ignored: true,

        reason:
          "Payment failure belongs to an obsolete or unknown Razorpay order.",
      };
    }

    const result = await markPaymentAsFailedFromWebhook({
      paymentId: payment.id,

      razorpayPaymentId,

      webhookProvider: "razorpay",

      webhookEventId: eventId,

      webhookEvent: payload.event,
    });

    // ----------------------------------------
    // DUPLICATE WEBHOOK
    // ----------------------------------------

    if (result === null) {
      return {
        processed: true,

        alreadyProcessed: true,

        duplicateEvent: true,
      };
    }

    // ----------------------------------------
    // PAYMENT ALREADY FINAL
    // ----------------------------------------

    if (result.status === "PAID" || result.status === "REFUNDED") {
      return {
        processed: true,

        alreadyProcessed: true,

        duplicateEvent: false,
      };
    }

    return {
      processed: true,

      alreadyProcessed: false,

      duplicateEvent: false,
    };
  }

  // ==========================================
  // 6. UNKNOWN / UNSUPPORTED EVENT
  // ==========================================

  await recordWebhookEvent({
    provider: "razorpay",

    eventId,

    event: payload.event,
  });

  return {
    processed: false,

    alreadyProcessed: false,

    duplicateEvent: false,
  };
};
