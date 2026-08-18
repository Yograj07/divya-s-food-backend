import { Prisma } from "../generated/prisma/client.js";

import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";

import { consumeOrderInventory } from "./inventoryRepository.js";
import { recordWebhookEventTx } from "./webhookRepository.js";

// ==========================================
// FIND ORDER
// ==========================================

export const findOrderById = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      payment: true,
    },
  });
};

// ==========================================
// CREATE PAYMENT
// ==========================================
//
// Creates the local Payment record after a
// Razorpay Order has been created.
//
// orderId is expected to be unique in the
// Payment table.
//
// Concurrent requests are handled by the
// database unique constraint.
//

export const createPayment = async (data: {
  orderId: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
}) => {
  try {
    return await prisma.payment.create({
      data: {
        orderId: data.orderId,

        provider: "razorpay",

        razorpayOrderId: data.razorpayOrderId,

        amount: data.amount,

        currency: data.currency,

        status: "CREATED",
      },
    });
  } catch (error) {
    // ========================================
    // CONCURRENT PAYMENT CREATION
    // ========================================
    //
    // Another request may have created the
    // Payment for this order between the
    // order lookup and this INSERT.
    //
    // The database unique constraint on
    // Payment.orderId is the final protection.
    //

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existingPayment = await prisma.payment.findUnique({
        where: {
          orderId: data.orderId,
        },
      });

      if (existingPayment) {
        return existingPayment;
      }
    }

    throw error;
  }
};

// ==========================================
// FIND PAYMENT BY RAZORPAY ORDER ID
// ==========================================

export const findPaymentByRazorpayOrderId = async (razorpayOrderId: string) => {
  return prisma.payment.findUnique({
    where: {
      razorpayOrderId,
    },

    include: {
      order: true,
    },
  });
};

// ==========================================
// FIND PAYMENT BY RAZORPAY PAYMENT ID
// ==========================================

export const findPaymentByRazorpayPaymentId = async (
  razorpayPaymentId: string,
) => {
  return prisma.payment.findUnique({
    where: {
      razorpayPaymentId,
    },

    include: {
      order: true,
    },
  });
};

// ==========================================
// RESET FAILED PAYMENT FOR RETRY
// ==========================================
//
// FAILED
//   ↓
// CREATED
//
// A retry receives a NEW Razorpay Order.
//
// This is intentionally atomic.
//
// If another request has already changed the
// payment state, we do not overwrite it.
//

export const resetFailedPaymentForRetry = async (data: {
  paymentId: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
}) => {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new AppError("Payment record not found.", 404);
    }

    // ========================================
    // ALREADY PAID
    // ========================================

    if (payment.status === "PAID") {
      throw new AppError("Payment has already been completed.", 409);
    }

    // ========================================
    // REFUNDED
    // ========================================

    if (payment.status === "REFUNDED") {
      throw new AppError("Payment has already been refunded.", 409);
    }

    // ========================================
    // ANOTHER REQUEST ALREADY RESET IT
    // ========================================

    if (payment.status === "CREATED") {
      if (payment.razorpayOrderId !== data.razorpayOrderId) {
        throw new AppError(
          "Payment retry is using a different Razorpay order.",
          409,
        );
      }

      return payment;
    }

    // ========================================
    // ONLY FAILED → CREATED
    // ========================================

    if (payment.status !== "FAILED") {
      throw new AppError(
        `Payment cannot be retried from ${payment.status} status.`,
        409,
      );
    }

    const updatedPayment = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: "FAILED",
      },

      data: {
        razorpayOrderId: data.razorpayOrderId,

        razorpayPaymentId: null,

        razorpaySignature: null,

        amount: data.amount,

        currency: data.currency,

        status: "CREATED",

        paidAt: null,
      },
    });

    // ========================================
    // CONCURRENT REQUEST LOST THE RACE
    // ========================================

    if (updatedPayment.count !== 1) {
      const currentPayment = await tx.payment.findUnique({
        where: {
          id: payment.id,
        },
      });

      if (
        currentPayment?.status === "CREATED" &&
        currentPayment.razorpayOrderId === data.razorpayOrderId
      ) {
        return currentPayment;
      }

      throw new AppError(
        "Payment state changed while processing the retry.",
        409,
      );
    }

    // ========================================
    // RESET ORDER PAYMENT STATE
    // ========================================

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "PENDING",
      },
    });

    return tx.payment.findUniqueOrThrow({
      where: {
        id: payment.id,
      },
    });
  });
};

// ==========================================
// MARK PAYMENT AS PAID
// ==========================================

export const markPaymentAsPaid = async (data: {
  paymentId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) => {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new AppError("Payment record not found.", 404);
    }

    // ========================================
    // IDEMPOTENT SUCCESS
    // ========================================

    if (payment.status === "PAID") {
      if (
        payment.razorpayPaymentId &&
        payment.razorpayPaymentId !== data.razorpayPaymentId
      ) {
        throw new AppError(
          "Payment has already been completed with a different payment ID.",
          409,
        );
      }

      return payment;
    }

    // ========================================
    // INVALID FINAL STATE
    // ========================================

    if (payment.status === "REFUNDED") {
      throw new AppError("Payment has already been refunded.", 400);
    }

    // ========================================
    // ONLY CREATED → PAID
    // ========================================

    if (payment.status !== "CREATED") {
      throw new AppError(
        `Payment cannot transition from ${payment.status} to PAID.`,
        409,
      );
    }

    // ========================================
    // ATOMIC STATE TRANSITION
    // ========================================

    const updatedPayment = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: "CREATED",
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        razorpaySignature: data.razorpaySignature,

        status: "PAID",

        paidAt: new Date(),
      },
    });

    // ========================================
    // CONCURRENT REQUEST LOST THE RACE
    // ========================================

    if (updatedPayment.count !== 1) {
      const currentPayment = await tx.payment.findUnique({
        where: {
          id: payment.id,
        },
      });

      if (
        currentPayment?.status === "PAID" &&
        currentPayment.razorpayPaymentId === data.razorpayPaymentId
      ) {
        return currentPayment;
      }

      throw new AppError(
        "Payment state changed while processing the payment.",
        409,
      );
    }

    // ========================================
    // CONSUME INVENTORY
    // ========================================

    await consumeOrderInventory(tx, payment.orderId);

    // ========================================
    // UPDATE ORDER
    // ========================================

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "PAID",

        status: "PAYMENT_CONFIRMED",

        statusHistory: {
          create: {
            status: "PAYMENT_CONFIRMED",

            note: "Payment verified successfully.",
          },
        },
      },
    });

    return tx.payment.findUniqueOrThrow({
      where: {
        id: payment.id,
      },
    });
  });
};

// ==========================================
// MARK PAYMENT AS PAID FROM WEBHOOK
// ==========================================

export const markPaymentAsPaidFromWebhook = async (data: {
  paymentId: string;
  razorpayPaymentId: string;

  webhookProvider: string;
  webhookEventId: string;
  webhookEvent: string;
}) => {
  return prisma.$transaction(async (tx) => {
    // ========================================
    // WEBHOOK IDEMPOTENCY
    // ========================================

    const existingWebhookEvent = await tx.webhookEvent.findUnique({
      where: {
        provider_eventId: {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
        },
      },
    });

    if (existingWebhookEvent) {
      return null;
    }

    // ========================================
    // FIND PAYMENT
    // ========================================

    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new AppError("Payment record not found.", 404);
    }

    // ========================================
    // IDEMPOTENT SUCCESS
    // ========================================

    if (payment.status === "PAID") {
      if (
        payment.razorpayPaymentId &&
        payment.razorpayPaymentId !== data.razorpayPaymentId
      ) {
        throw new AppError(
          "Payment has already been completed with a different payment ID.",
          409,
        );
      }

      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });

      return payment;
    }

    // ========================================
    // REFUNDED IS FINAL
    // ========================================

    if (payment.status === "REFUNDED") {
      throw new AppError("Payment has already been refunded.", 409);
    }

    // ========================================
    // ONLY CREATED → PAID
    // ========================================

    if (payment.status !== "CREATED") {
      throw new AppError(
        `Payment cannot transition from ${payment.status} to PAID.`,
        409,
      );
    }

    // ========================================
    // ATOMIC STATE TRANSITION
    // ========================================

    const updatedPayment = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: "CREATED",
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        status: "PAID",

        paidAt: new Date(),
      },
    });

    // ========================================
    // CONCURRENT REQUEST LOST THE RACE
    // ========================================

    if (updatedPayment.count !== 1) {
      const currentPayment = await tx.payment.findUnique({
        where: {
          id: payment.id,
        },
      });

      if (
        currentPayment?.status === "PAID" &&
        currentPayment.razorpayPaymentId === data.razorpayPaymentId
      ) {
        await recordWebhookEventTx(tx, {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
          event: data.webhookEvent,
        });

        return currentPayment;
      }

      throw new AppError(
        "Payment state changed while processing the payment.",
        409,
      );
    }

    // ========================================
    // CONSUME INVENTORY
    // ========================================

    await consumeOrderInventory(tx, payment.orderId);

    // ========================================
    // UPDATE ORDER
    // ========================================

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "PAID",

        status: "PAYMENT_CONFIRMED",

        statusHistory: {
          create: {
            status: "PAYMENT_CONFIRMED",

            note: "Payment confirmed by Razorpay webhook.",
          },
        },
      },
    });

    // ========================================
    // RECORD WEBHOOK EVENT
    // ========================================

    await recordWebhookEventTx(tx, {
      provider: data.webhookProvider,
      eventId: data.webhookEventId,
      event: data.webhookEvent,
    });

    return tx.payment.findUniqueOrThrow({
      where: {
        id: payment.id,
      },
    });
  });
};

// ==========================================
// MARK PAYMENT AS FAILED FROM WEBHOOK
// ==========================================

export const markPaymentAsFailedFromWebhook = async (data: {
  paymentId: string;
  razorpayPaymentId: string;

  webhookProvider: string;
  webhookEventId: string;
  webhookEvent: string;
}) => {
  return prisma.$transaction(async (tx) => {
    // ======================================
    // WEBHOOK IDEMPOTENCY
    // ======================================

    const existingWebhookEvent = await tx.webhookEvent.findUnique({
      where: {
        provider_eventId: {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
        },
      },
    });

    if (existingWebhookEvent) {
      return null;
    }

    // ======================================
    // FIND PAYMENT
    // ======================================

    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new AppError("Payment record not found.", 404);
    }

    // ======================================
    // ALREADY PAID
    // ======================================

    if (payment.status === "PAID") {
      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });

      return payment;
    }

    // ======================================
    // REFUNDED IS FINAL
    // ======================================

    if (payment.status === "REFUNDED") {
      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });

      return payment;
    }

    // ======================================
    // ALREADY FAILED
    // ======================================

    if (payment.status === "FAILED") {
      if (
        payment.razorpayPaymentId &&
        payment.razorpayPaymentId !== data.razorpayPaymentId
      ) {
        throw new AppError(
          "Payment has already failed with a different payment ID.",
          409,
        );
      }

      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });

      return payment;
    }

    // ======================================
    // ONLY CREATED → FAILED
    // ======================================

    if (payment.status !== "CREATED") {
      throw new AppError(
        `Payment cannot transition from ${payment.status} to FAILED.`,
        409,
      );
    }

    // ======================================
    // ATOMIC STATE TRANSITION
    // ======================================

    const updatedPayment = await tx.payment.updateMany({
      where: {
        id: payment.id,
        status: "CREATED",
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        status: "FAILED",
      },
    });

    // ======================================
    // CONCURRENT REQUEST LOST THE RACE
    // ======================================

    if (updatedPayment.count !== 1) {
      const currentPayment = await tx.payment.findUnique({
        where: {
          id: payment.id,
        },
      });

      if (
        currentPayment?.status === "FAILED" &&
        currentPayment.razorpayPaymentId === data.razorpayPaymentId
      ) {
        await recordWebhookEventTx(tx, {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
          event: data.webhookEvent,
        });

        return currentPayment;
      }

      throw new AppError(
        "Payment state changed while processing the payment.",
        409,
      );
    }

    // ======================================
    // UPDATE ORDER
    // ======================================

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "FAILED",
      },
    });

    // ======================================
    // RECORD WEBHOOK EVENT
    // ======================================

    await recordWebhookEventTx(tx, {
      provider: data.webhookProvider,
      eventId: data.webhookEventId,
      event: data.webhookEvent,
    });

    return tx.payment.findUniqueOrThrow({
      where: {
        id: payment.id,
      },
    });
  });
};
