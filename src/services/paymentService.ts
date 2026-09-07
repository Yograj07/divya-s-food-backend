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
  createRefund,
  findRefundableOrder,
  markRefundFailed,
  markRefundInitiated,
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

export const createRazorpayOrder = async (
  orderId: string,
) => {
  const order = await findOrderById(orderId);

  if (!order) {
    throw new AppError(
      "Order not found.",
      404,
    );
  }

  if (
    order.status !==
    "ORDER_RECEIVED"
  ) {
    throw new AppError(
      `Payment cannot be initiated for an order in ${order.status} status.`,
      400,
    );
  }

  if (
    order.paymentStatus ===
    "PAID"
  ) {
    throw new AppError(
      "Order has already been paid.",
      400,
    );
  }

  if (
    order.paymentStatus ===
    "REFUNDED"
  ) {
    throw new AppError(
      "This order has already been refunded.",
      400,
    );
  }

  const amountInPaise = Math.round(
    Number(order.grandTotal) * 100,
  );

  if (amountInPaise < 100) {
    throw new AppError(
      "Order amount must be at least ₹1.00 (100 paise).",
      400,
    );
  }

  // ==========================================
  // EXISTING PAYMENT
  // ==========================================

  if (order.payment) {
    // ----------------------------------------
    // CREATED PAYMENT
    // ----------------------------------------

    if (
      order.payment.status ===
      "CREATED"
    ) {
      if (
        !order.payment
          .razorpayOrderId
      ) {
        throw new AppError(
          "Razorpay order ID is missing.",
          500,
        );
      }

      return {
        paymentId:
          order.payment.id,

        razorpayOrderId:
          order.payment.razorpayOrderId,

        amount:
          Number(
            order.payment.amount,
          ),

        currency:
          order.payment.currency,

        keyId:
          env.razorpayKeyId,
      };
    }

    // ----------------------------------------
    // FAILED PAYMENT → RETRY
    // ----------------------------------------

    if (
      order.payment.status ===
      "FAILED"
    ) {
      let razorpayOrder;
      try {
        razorpayOrder = await razorpay.orders.create({
          amount: amountInPaise,
          currency: order.currency,
          receipt: order.orderNumber,
        });
      } catch (error: any) {
        console.error("[PAYMENT] Failed to create Razorpay order for retry:", error);
        if (error?.statusCode === 401 || (error?.error?.code === "BAD_REQUEST_ERROR" && error?.error?.description?.includes("authenticate"))) {
          throw new AppError("Razorpay authentication failed. Please check your credentials.", 401);
        }
        throw new AppError(error?.error?.description || "Failed to create Razorpay order.", 500);
      }

      const payment =
        await resetFailedPaymentForRetry(
          {
            paymentId:
              order.payment.id,

            razorpayOrderId:
              razorpayOrder.id,

            amount:
              Number(
                order.grandTotal,
              ),

            currency:
              order.currency,
          },
        );

      if (
        !payment.razorpayOrderId
      ) {
        throw new AppError(
          "Razorpay order ID is missing after payment retry.",
          500,
        );
      }

      return {
        paymentId:
          payment.id,

        razorpayOrderId:
          payment.razorpayOrderId,

        amount:
          Number(
            payment.amount,
          ),

        currency:
          payment.currency,

        keyId:
          env.razorpayKeyId,
      };
    }

    // ----------------------------------------
    // OTHER PAYMENT STATES
    // ----------------------------------------

    throw new AppError(
      `Payment cannot be initiated from ${order.payment.status} status.`,
      400,
    );
  }

  // ==========================================
  // CREATE NEW RAZORPAY ORDER
  // ==========================================

  let razorpayOrder;
  try {
    razorpayOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: order.currency,
      receipt: order.orderNumber,
    });
  } catch (error: any) {
    console.error("[PAYMENT] Failed to create Razorpay order:", error);
    if (error?.statusCode === 401 || (error?.error?.code === "BAD_REQUEST_ERROR" && error?.error?.description?.includes("authenticate"))) {
      throw new AppError("Razorpay authentication failed. Please check your credentials.", 401);
    }
    throw new AppError(error?.error?.description || "Failed to create Razorpay order.", 500);
  }

  const payment =
    await createPayment({
      orderId:
        order.id,

      razorpayOrderId:
        razorpayOrder.id,

      amount:
        Number(
          order.grandTotal,
        ),

      currency:
        order.currency,
    });

  if (
    !payment.razorpayOrderId
  ) {
    throw new AppError(
      "Razorpay order ID is missing after payment creation.",
      500,
    );
  }

  return {
    paymentId:
      payment.id,

    razorpayOrderId:
      payment.razorpayOrderId,

    amount:
      Number(
        payment.amount,
      ),

    currency:
      payment.currency,

    keyId:
      env.razorpayKeyId,
  };
};

// ==========================================
// VERIFY RAZORPAY PAYMENT
// ==========================================

export const verifyRazorpayPayment =
  async (input: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) => {
    // ========================================
    // FIND LOCAL PAYMENT
    // ========================================

    const payment =
      await findPaymentByRazorpayOrderId(
        input.razorpayOrderId,
      );

    if (!payment) {
      throw new AppError(
        "Payment record not found.",
        404,
      );
    }

    // ========================================
    // ONLINE PAYMENT ONLY
    // ========================================

    if (
      payment.method !==
      "ONLINE"
    ) {
      throw new AppError(
        "This payment is not an online payment.",
        409,
      );
    }

    // ========================================
    // LOCAL RAZORPAY ORDER ID REQUIRED
    // ========================================
    //
    // Important TypeScript/runtime guard.
    //
    // Database field can be nullable,
    // but payment verification requires it.
    //
    // ========================================

    if (
      !payment.razorpayOrderId
    ) {
      throw new AppError(
        "Razorpay order ID is missing from the local payment.",
        409,
      );
    }

    // ========================================
    // VERIFY ORDER ID
    // ========================================

    if (
      payment.razorpayOrderId !==
      input.razorpayOrderId
    ) {
      throw new AppError(
        "Razorpay order ID does not match the local payment.",
        400,
      );
    }

    // ========================================
    // ALREADY PAID
    // ========================================

    if (
      payment.status ===
      "PAID"
    ) {
      if (
        payment.razorpayPaymentId &&
        payment.razorpayPaymentId !==
          input.razorpayPaymentId
      ) {
        throw new AppError(
          "Payment has already been completed with a different payment ID.",
          409,
        );
      }

      return payment;
    }

    // ========================================
    // ALREADY REFUNDED
    // ========================================

    if (
      payment.status ===
      "REFUNDED"
    ) {
      throw new AppError(
        "Payment has already been refunded.",
        409,
      );
    }

    // ========================================
    // PAYMENT MUST BE CREATED
    // ========================================

    if (
      payment.status !==
      "CREATED"
    ) {
      throw new AppError(
        `Payment cannot be verified from ${payment.status} status.`,
        409,
      );
    }

    // ========================================
    // PAYMENT ID VALIDATION
    // ========================================

    if (
      !input.razorpayPaymentId
    ) {
      throw new AppError(
        "Razorpay payment ID is missing.",
        400,
      );
    }

    // ========================================
    // SIGNATURE VALIDATION
    // ========================================

    if (
      !input.razorpaySignature
    ) {
      throw new AppError(
        "Razorpay payment signature is missing.",
        400,
      );
    }

    // ========================================
    // LOCAL PAYMENT ID CHECK
    // ========================================

    if (
      payment.razorpayPaymentId &&
      payment.razorpayPaymentId !==
        input.razorpayPaymentId
    ) {
      throw new AppError(
        "Payment ID does not match the local payment.",
        400,
      );
    }

    // ========================================
    // DUPLICATE PAYMENT CHECK
    // ========================================

    const existingPayment =
      await findPaymentByRazorpayPaymentId(
        input.razorpayPaymentId,
      );

    if (
      existingPayment &&
      existingPayment.id !==
        payment.id
    ) {
      throw new AppError(
        "Payment has already been processed.",
        409,
      );
    }

    // ========================================
    // GENERATE PAYMENT SIGNATURE
    // ========================================

    const generatedSignature =
      crypto
        .createHmac(
          "sha256",
          env.razorpayKeySecret,
        )
        .update(
          `${payment.razorpayOrderId}|${input.razorpayPaymentId}`,
        )
        .digest("hex");

    const providedSignature =
      input.razorpaySignature.trim();

    // ========================================
    // SIGNATURE LENGTH CHECK
    // ========================================

    if (
      generatedSignature.length !==
      providedSignature.length
    ) {
      throw new AppError(
        "Invalid payment signature.",
        400,
      );
    }

    // ========================================
    // TIMING-SAFE SIGNATURE COMPARISON
    // ========================================

    const signaturesMatch =
      crypto.timingSafeEqual(
        Buffer.from(
          generatedSignature,
          "utf8",
        ),
        Buffer.from(
          providedSignature,
          "utf8",
        ),
      );

    if (!signaturesMatch) {
      throw new AppError(
        "Invalid payment signature.",
        400,
      );
    }

    // ========================================
    // FETCH PAYMENT FROM RAZORPAY
    // ========================================

    let razorpayPayment;

    try {
      razorpayPayment =
        await razorpay.payments.fetch(
          input.razorpayPaymentId,
        );
    } catch (error) {
      console.error(
        "[PAYMENT] Failed to fetch payment from Razorpay:",
        error,
      );

      throw new AppError(
        "Unable to verify payment with Razorpay.",
        502,
      );
    }

    // ========================================
    // VERIFY PAYMENT ID
    // ========================================

    if (
      razorpayPayment.id !==
      input.razorpayPaymentId
    ) {
      throw new AppError(
        "Razorpay payment ID does not match.",
        400,
      );
    }

    // ========================================
    // VERIFY RAZORPAY ORDER ID
    // ========================================

    if (
      razorpayPayment.order_id !==
      payment.razorpayOrderId
    ) {
      throw new AppError(
        "Razorpay payment does not belong to this order.",
        400,
      );
    }

    // ========================================
    // VERIFY AMOUNT
    // ========================================

    const expectedAmount =
      Math.round(
        Number(
          payment.amount,
        ) * 100,
      );

    if (
      razorpayPayment.amount !==
      expectedAmount
    ) {
      throw new AppError(
        "Razorpay payment amount does not match the local payment.",
        400,
      );
    }

    // ========================================
    // VERIFY CURRENCY
    // ========================================

    if (
      razorpayPayment.currency !==
      payment.currency
    ) {
      throw new AppError(
        "Razorpay payment currency does not match the local payment.",
        400,
      );
    }

    // ========================================
    // VERIFY CAPTURE STATUS
    // ========================================

    if (
      razorpayPayment.status !==
      "captured"
    ) {
      throw new AppError(
        `Payment has not been captured. Current Razorpay status: ${razorpayPayment.status}.`,
        409,
      );
    }

    // ========================================
    // MARK PAYMENT PAID
    // ========================================

    const paidPayment =
      await markPaymentAsPaid({
      paymentId:
        payment.id,

      razorpayPaymentId:
        input.razorpayPaymentId,

      razorpaySignature:
        input.razorpaySignature,
      });

    return paidPayment;
  };

// ==========================================
// CREATE RAZORPAY REFUND
// ==========================================

export const createRazorpayRefund =
  async (data: {
    orderId: string;
    reason?: string;
  }) => {
    const order =
      await findRefundableOrder(
        data.orderId,
      );

    if (!order) {
      throw new AppError(
        "Order not found.",
        404,
      );
    }

    if (!order.payment) {
      throw new AppError(
        "Payment record not found.",
        404,
      );
    }

    // ========================================
    // ONLINE ONLY
    // ========================================

    if (
      order.payment.method !==
      "ONLINE"
    ) {
      throw new AppError(
        "Only online payments can be refunded through Razorpay.",
        409,
      );
    }

    // ========================================
    // PAYMENT MUST BE PAID
    // ========================================

    if (
      order.payment.status !==
      "PAID"
    ) {
      throw new AppError(
        `Payment cannot be refunded from ${order.payment.status} status.`,
        409,
      );
    }

    // ========================================
    // RAZORPAY PAYMENT ID REQUIRED
    // ========================================

    if (
      !order.payment
        .razorpayPaymentId
    ) {
      throw new AppError(
        "Razorpay payment ID is missing.",
        409,
      );
    }

    // ========================================
    // CHECK EXISTING REFUND
    // ========================================

    if (
      order.refunds.length > 0
    ) {
      const existingRefund =
        order.refunds[0];

      if (
        existingRefund.status ===
        "PROCESSED"
      ) {
        throw new AppError(
          "This order has already been refunded.",
          409,
        );
      }

      throw new AppError(
        "A refund is already in progress for this order.",
        409,
      );
    }

    // ========================================
    // CREATE LOCAL REFUND
    // ========================================

    const {
      refund,
      created,
    } =
      await createRefund({
        orderId:
          order.id,

        paymentId:
          order.payment.id,

        amount:
          Number(
            order.payment.amount,
          ),

        currency:
          order.payment.currency,

        reason:
          data.reason,
      });

    if (!created) {
      if (
        refund.status ===
        "PROCESSED"
      ) {
        throw new AppError(
          "This order has already been refunded.",
          409,
        );
      }

      throw new AppError(
        "A refund is already in progress for this order.",
        409,
      );
    }

    // ========================================
    // CREATE RAZORPAY REFUND
    // ========================================

    let razorpayRefund;

    try {
      razorpayRefund =
        await razorpay.payments.refund(
          order.payment
            .razorpayPaymentId,
          {
            amount:
              Math.round(
                Number(
                  refund.amount,
                ) * 100,
              ),

            receipt:
              order.orderNumber,

            notes: {
              orderId:
                order.id,

              reason:
                data.reason ??
                "Order refund",
            },
          },
        );
    } catch (error) {
      await markRefundFailed({
        refundId:
          refund.id,
      });

      console.error(
        "[REFUND] Razorpay refund failed:",
        error,
      );

      throw new AppError(
        "Unable to initiate refund with Razorpay.",
        502,
      );
    }

    // ========================================
    // MARK REFUND INITIATED
    // ========================================

    const initiated =
      await markRefundInitiated({
        refundId:
          refund.id,

        razorpayRefundId:
          razorpayRefund.id,
      });

    return {
      refund:
        initiated.refund,

      order:
        initiated.order,

      razorpayRefundId:
        razorpayRefund.id,
    };
  };

// ==========================================
// PROCESS RAZORPAY WEBHOOK
// ==========================================

export const processRazorpayWebhook =
  async (
    rawBody: Buffer,
    signature:
      | string
      | undefined,
    eventId:
      | string
      | undefined,
  ) => {
    // ========================================
    // BASIC VALIDATION
    // ========================================

    if (!signature) {
      throw new AppError(
        "Razorpay webhook signature is missing.",
        400,
      );
    }

    if (!eventId) {
      throw new AppError(
        "Razorpay webhook event ID is missing.",
        400,
      );
    }

    // ========================================
    // WEBHOOK SECRET
    // ========================================

    if (
      !env.razorpayWebhookSecret
    ) {
      console.error(
        "[RAZORPAY WEBHOOK] RAZORPAY_WEBHOOK_SECRET is missing.",
      );

      throw new AppError(
        "Razorpay webhook secret is not configured.",
        500,
      );
    }

    // ========================================
    // VERIFY WEBHOOK SIGNATURE
    // ========================================

    const generatedSignature =
      crypto
        .createHmac(
          "sha256",
          env.razorpayWebhookSecret,
        )
        .update(rawBody)
        .digest("hex");

    const providedSignature =
      signature.trim();

    const signaturesMatch =
      generatedSignature.length ===
        providedSignature.length &&
      crypto.timingSafeEqual(
        Buffer.from(
          generatedSignature,
          "utf8",
        ),
        Buffer.from(
          providedSignature,
          "utf8",
        ),
      );

    if (!signaturesMatch) {
      console.error(
        "[RAZORPAY WEBHOOK] Signature verification failed.",
      );

      console.error(
        "[RAZORPAY WEBHOOK] Event ID:",
        eventId,
      );

      console.error(
        "[RAZORPAY WEBHOOK] Raw body length:",
        rawBody.length,
      );

      throw new AppError(
        "Invalid Razorpay webhook signature.",
        400,
      );
    }

    // ========================================
    // PARSE PAYLOAD
    // ========================================

    let payload:
      RazorpayWebhookPayload;

    try {
      payload =
        JSON.parse(
          rawBody.toString(
            "utf8",
          ),
        );
    } catch {
      throw new AppError(
        "Invalid webhook payload.",
        400,
      );
    }

    console.log(
      "[RAZORPAY WEBHOOK] Received event:",
      payload.event,
    );

    // ========================================
    // WEBHOOK IDEMPOTENCY
    // ========================================

    const existingEvent =
      await findWebhookEvent(
        "razorpay",
        eventId,
      );

    if (existingEvent) {
      return {
        processed: true,
        alreadyProcessed: true,
        duplicateEvent: true,
      };
    }

    // ========================================
    // REFUND WEBHOOKS
    // ========================================

    if (
      payload.event ===
        "refund.created" ||
      payload.event ===
        "refund.processed" ||
      payload.event ===
        "refund.failed"
    ) {
      const refundEntity =
        payload.payload
          .refund?.entity;

      const razorpayRefundId =
        refundEntity?.id;

      if (!razorpayRefundId) {
        throw new AppError(
          "Webhook refund information is incomplete.",
          400,
        );
      }

      // --------------------------------------
      // REFUND CREATED
      // --------------------------------------

      if (
        payload.event ===
        "refund.created"
      ) {
        await recordWebhookEvent({
          provider:
            "razorpay",

          eventId,

          event:
            payload.event,
        });

        return {
          processed: true,

          alreadyProcessed: false,

          duplicateEvent: false,
        };
      }

      // --------------------------------------
      // REFUND PROCESSED
      // --------------------------------------

      if (
        payload.event ===
        "refund.processed"
      ) {
        const result =
          await markRefundProcessedByRazorpayId(
            {
              razorpayRefundId,

              webhookProvider:
                "razorpay",

              webhookEventId:
                eventId,

              webhookEvent:
                payload.event,
            },
          );

        if (!result) {
          throw new AppError(
            "Local refund record not found.",
            404,
          );
        }

        return {
          processed: true,

          alreadyProcessed:
            result.alreadyProcessed,

          duplicateEvent: false,
        };
      }

      // --------------------------------------
      // REFUND FAILED
      // --------------------------------------

      if (
        payload.event ===
        "refund.failed"
      ) {
        const result =
          await markRefundFailedByRazorpayId(
            {
              razorpayRefundId,

              webhookProvider:
                "razorpay",

              webhookEventId:
                eventId,

              webhookEvent:
                payload.event,
            },
          );

        if (!result) {
          throw new AppError(
            "Local refund record not found.",
            404,
          );
        }

        return {
          processed: true,

          alreadyProcessed:
            result.alreadyProcessed ??
            false,

          duplicateEvent: false,
        };
      }
    }

    // ========================================
    // PAYMENT WEBHOOK DATA
    // ========================================

    const paymentEntity =
      payload.payload
        .payment?.entity;

    const razorpayPaymentId =
      paymentEntity?.id;

    const razorpayOrderId =
      paymentEntity?.order_id;

    // ========================================
    // PAYMENT CAPTURED
    // ========================================

    if (
      payload.event ===
      "payment.captured"
    ) {
      if (
        !razorpayPaymentId ||
        !razorpayOrderId
      ) {
        throw new AppError(
          "Webhook payment information is incomplete.",
          400,
        );
      }

      const payment =
        await findPaymentByRazorpayOrderId(
          razorpayOrderId,
        );

      // --------------------------------------
      // UNKNOWN / OLD ORDER
      // --------------------------------------

      if (!payment) {
        await recordWebhookEvent({
          provider:
            "razorpay",

          eventId,

          event:
            payload.event,
        });

        return {
          processed: true,

          alreadyProcessed: false,

          duplicateEvent: false,

          ignored: true,

          reason:
            "Payment belongs to an unknown or obsolete Razorpay order.",
        };
      }

      // --------------------------------------
      // VERIFY AMOUNT
      // --------------------------------------

      if (
        paymentEntity?.amount !==
          undefined &&
        paymentEntity.amount !==
          Math.round(
            Number(
              payment.amount,
            ) * 100,
          )
      ) {
        throw new AppError(
          "Webhook payment amount does not match local payment.",
          400,
        );
      }

      // --------------------------------------
      // VERIFY CURRENCY
      // --------------------------------------

      if (
        paymentEntity?.currency &&
        paymentEntity.currency !==
          payment.currency
      ) {
        throw new AppError(
          "Webhook payment currency does not match local payment.",
          400,
        );
      }

      // --------------------------------------
      // MARK PAID
      // --------------------------------------

      const result =
        await markPaymentAsPaidFromWebhook(
          {
            paymentId:
              payment.id,

            razorpayPaymentId,

            webhookProvider:
              "razorpay",

            webhookEventId:
              eventId,

            webhookEvent:
              payload.event,
          },
        );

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

    // ========================================
    // PAYMENT FAILED
    // ========================================

    if (
      payload.event ===
      "payment.failed"
    ) {
      if (
        !razorpayPaymentId ||
        !razorpayOrderId
      ) {
        throw new AppError(
          "Webhook payment information is incomplete.",
          400,
        );
      }

      const payment =
        await findPaymentByRazorpayOrderId(
          razorpayOrderId,
        );

      // --------------------------------------
      // UNKNOWN / OLD ORDER
      // --------------------------------------

      if (!payment) {
        await recordWebhookEvent({
          provider:
            "razorpay",

          eventId,

          event:
            payload.event,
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

      // --------------------------------------
      // MARK FAILED
      // --------------------------------------

      const result =
        await markPaymentAsFailedFromWebhook(
          {
            paymentId:
              payment.id,

            razorpayPaymentId,

            webhookProvider:
              "razorpay",

            webhookEventId:
              eventId,

            webhookEvent:
              payload.event,
          },
        );

      if (result === null) {
        return {
          processed: true,

          alreadyProcessed: true,

          duplicateEvent: true,
        };
      }

      // --------------------------------------
      // PAID / REFUNDED CANNOT BE REVERSED
      // --------------------------------------

      if (
        result.status ===
          "PAID" ||
        result.status ===
          "REFUNDED"
      ) {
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

    // ========================================
    // UNKNOWN / UNSUPPORTED EVENT
    // ========================================

    await recordWebhookEvent({
      provider:
        "razorpay",

      eventId,

      event:
        payload.event,
    });

    return {
      processed: false,

      alreadyProcessed: false,

      duplicateEvent: false,
    };
  };
