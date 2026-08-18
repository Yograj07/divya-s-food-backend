import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../config/database.js";
import { recordWebhookEventTx } from "./webhookRepository.js";
import { AppError } from "../utils/AppError.js";

// ==========================================
// FIND REFUNDABLE ORDER
// ==========================================

export const findRefundableOrder = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      payment: true,

      refunds: {
        orderBy: {
          createdAt: "desc",
        },

        take: 1,
      },
    },
  });
};

// ==========================================
// CREATE LOCAL REFUND
// ==========================================

export const createRefund = async (data: {
  orderId: string;
  paymentId: string;
  amount: number;
  currency: string;
  reason?: string;
}) => {
  try {
    const refund = await prisma.refund.create({
      data: {
        orderId: data.orderId,
        paymentId: data.paymentId,
        amount: data.amount,
        currency: data.currency,
        provider: "razorpay",
        status: "PENDING",
        reason: data.reason,
      },
    });

    return {
      refund,
      created: true,
    };
  } catch (error) {
    // ========================================
    // CONCURRENT REFUND CREATION
    // ========================================
    //
    // Another request may have created the
    // refund between our order lookup and
    // this INSERT.
    //

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existingRefund = await prisma.refund.findUnique({
        where: {
          orderId: data.orderId,
        },
      });

      if (existingRefund) {
        return {
          refund: existingRefund,
          created: false,
        };
      }
    }

    throw error;
  }
};

// ==========================================
// MARK REFUND FAILED
// ==========================================

export const markRefundFailed = async (data: { refundId: string }) => {
  return prisma.refund.update({
    where: {
      id: data.refundId,
    },

    data: {
      status: "FAILED",
    },
  });
};

// ==========================================
// MARK REFUND INITIATED
// ==========================================
//
// Razorpay has accepted the refund request.
//
// Local state:
// Refund  -> PENDING
// Order   -> CANCELLED
// Payment -> PAID
//
// Payment remains PAID until Razorpay confirms
// that the refund has actually been processed.
//

export const markRefundInitiated = async (data: {
  refundId: string;
  razorpayRefundId: string;
}) => {
  return prisma.$transaction(async (tx) => {
    const refund = await tx.refund.update({
      where: {
        id: data.refundId,
      },

      data: {
        razorpayRefundId: data.razorpayRefundId,

        status: "PENDING",
      },
    });

    const order = await tx.order.update({
      where: {
        id: refund.orderId,
      },

      data: {
        status: "CANCELLED",

        statusHistory: {
          create: {
            status: "CANCELLED",
            note: "Order cancelled and refund initiated.",
          },
        },
      },

      select: {
        id: true,
        orderNumber: true,
        trackingId: true,
        status: true,
        paymentStatus: true,
      },
    });

    return {
      refund,
      order,
    };
  });
};

// ==========================================
// FIND REFUND BY RAZORPAY REFUND ID
// ==========================================

export const findRefundByRazorpayRefundId = async (
  razorpayRefundId: string,
) => {
  return prisma.refund.findUnique({
    where: {
      razorpayRefundId,
    },
  });
};
  

// ==========================================
// MARK REFUND PROCESSED
// ==========================================
//
// Used by:
// 1. Razorpay refund.processed webhook
// 2. Admin reconciliation
//
// Webhook processing:
//
// Refund       → PROCESSED
// Payment      → REFUNDED
// Order        → paymentStatus REFUNDED
// WebhookEvent → recorded
//
// All webhook-related changes happen inside
// ONE transaction.
//

// ==========================================
// MARK REFUND PROCESSED
// ==========================================
//
// Used by:
// 1. Razorpay refund.processed webhook
// 2. Admin reconciliation
//
// Provider-confirmed final state:
//
// Refund       → PROCESSED
// Payment      → REFUNDED
// Order        → paymentStatus REFUNDED
// WebhookEvent → recorded
//
// Everything happens inside ONE transaction.
//

export const markRefundProcessedByRazorpayId = async (data: {
  razorpayRefundId: string;
  webhookProvider?: string;
  webhookEventId?: string;
  webhookEvent?: string;
}) => {
  return prisma.$transaction(async (tx) => {
    // ========================================
    // WEBHOOK IDEMPOTENCY
    // ========================================

    if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
      const existingEvent = await tx.webhookEvent.findUnique({
        where: {
          provider_eventId: {
            provider: data.webhookProvider,
            eventId: data.webhookEventId,
          },
        },
      });

      if (existingEvent) {
        return null;
      }
    }

    // ========================================
    // FIND REFUND
    // ========================================

    const refund = await tx.refund.findUnique({
      where: {
        razorpayRefundId: data.razorpayRefundId,
      },
    });

    if (!refund) {
      return null;
    }

    // ========================================
    // ALREADY PROCESSED
    // ========================================

    if (refund.status === "PROCESSED") {
      const payment = await tx.payment.update({
        where: {
          id: refund.paymentId,
        },

        data: {
          status: "REFUNDED",
        },
      });

      const order = await tx.order.update({
        where: {
          id: refund.orderId,
        },

        data: {
          paymentStatus: "REFUNDED",
        },
      });

      if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
        await recordWebhookEventTx(tx, {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
          event: data.webhookEvent,
        });
      }

      return {
        refund,
        alreadyProcessed: true,
        synchronized: true,
        payment,
        order,
      };
    }

    // ========================================
    // PROCESS REFUND
    // ========================================
    //
    // PENDING → PROCESSED
    //
    // We also allow FAILED → PROCESSED here.
    //
    // Reason:
    // The provider is the authoritative source
    // for the actual refund outcome.
    //
    // If a refund.failed webhook arrived first
    // and refund.processed arrives afterward,
    // the successful provider state must win.
    //

    if (refund.status !== "PENDING" && refund.status !== "FAILED") {
      throw new AppError(
        `Refund cannot transition from ${refund.status} to PROCESSED.`,
        409,
      );
    }

    const updatedRefund = await tx.refund.updateMany({
      where: {
        id: refund.id,

        status: {
          in: ["PENDING", "FAILED"],
        },
      },

      data: {
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    // ========================================
    // CONCURRENT REQUEST LOST THE RACE
    // ========================================

    if (updatedRefund.count !== 1) {
      const currentRefund = await tx.refund.findUnique({
        where: {
          id: refund.id,
        },
      });

      if (currentRefund?.status === "PROCESSED") {
        const payment = await tx.payment.update({
          where: {
            id: currentRefund.paymentId,
          },

          data: {
            status: "REFUNDED",
          },
        });

        const order = await tx.order.update({
          where: {
            id: currentRefund.orderId,
          },

          data: {
            paymentStatus: "REFUNDED",
          },
        });

        if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
          await recordWebhookEventTx(tx, {
            provider: data.webhookProvider,
            eventId: data.webhookEventId,
            event: data.webhookEvent,
          });
        }

        return {
          refund: currentRefund,
          alreadyProcessed: true,
          synchronized: true,
          payment,
          order,
        };
      }

      throw new AppError(
        "Refund state changed while processing the refund.",
        409,
      );
    }

    // ========================================
    // UPDATE PAYMENT
    // ========================================

    const payment = await tx.payment.update({
      where: {
        id: refund.paymentId,
      },

      data: {
        status: "REFUNDED",
      },
    });

    // ========================================
    // UPDATE ORDER
    // ========================================

    const order = await tx.order.update({
      where: {
        id: refund.orderId,
      },

      data: {
        paymentStatus: "REFUNDED",
      },
    });

    // ========================================
    // RECORD WEBHOOK EVENT
    // ========================================

    if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });
    }

    // ========================================
    // RETURN
    // ========================================

    const finalRefund = await tx.refund.findUniqueOrThrow({
      where: {
        id: refund.id,
      },
    });

    return {
      refund: finalRefund,
      alreadyProcessed: false,
      synchronized: true,
      payment,
      order,
    };
  });
};

// ==========================================
// MARK REFUND FAILED
// ==========================================
//
// Provider-confirmed failure:
//
// Refund       → FAILED
// Payment      → remains PAID
// Order        → remains CANCELLED
// PaymentStatus→ remains PAID
// WebhookEvent → recorded
//
// Everything happens inside ONE transaction.
//

export const markRefundFailedByRazorpayId = async (data: {
  razorpayRefundId: string;

  webhookProvider?: string;
  webhookEventId?: string;
  webhookEvent?: string;
}) => {
  return prisma.$transaction(async (tx) => {
    // ========================================
    // WEBHOOK IDEMPOTENCY
    // ========================================

    if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
      const existingEvent = await tx.webhookEvent.findUnique({
        where: {
          provider_eventId: {
            provider: data.webhookProvider,
            eventId: data.webhookEventId,
          },
        },
      });

      if (existingEvent) {
        return null;
      }
    }

    // ========================================
    // FIND REFUND
    // ========================================

    const refund = await tx.refund.findUnique({
      where: {
        razorpayRefundId: data.razorpayRefundId,
      },
    });

    if (!refund) {
      return null;
    }

    // ========================================
    // ALREADY PROCESSED
    // ========================================
    //
    // A processed refund can NEVER move
    // backwards to FAILED.
    //

    if (refund.status === "PROCESSED") {
      if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
        await recordWebhookEventTx(tx, {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
          event: data.webhookEvent,
        });
      }

      return {
        refund,
        alreadyProcessed: true,
      };
    }

    // ========================================
    // ALREADY FAILED
    // ========================================

    if (refund.status === "FAILED") {
      if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
        await recordWebhookEventTx(tx, {
          provider: data.webhookProvider,
          eventId: data.webhookEventId,
          event: data.webhookEvent,
        });
      }

      return {
        refund,
        alreadyProcessed: true,
      };
    }

    // ========================================
    // ONLY PENDING → FAILED
    // ========================================

    if (refund.status !== "PENDING") {
      throw new AppError(
        `Refund cannot transition from ${refund.status} to FAILED.`,
        409,
      );
    }

    // ========================================
    // ATOMIC STATE TRANSITION
    // ========================================

    const updatedRefund = await tx.refund.updateMany({
      where: {
        id: refund.id,
        status: "PENDING",
      },

      data: {
        status: "FAILED",
      },
    });

    // ========================================
    // CONCURRENT REQUEST LOST THE RACE
    // ========================================

    if (updatedRefund.count !== 1) {
      const currentRefund = await tx.refund.findUnique({
        where: {
          id: refund.id,
        },
      });

      if (currentRefund?.status === "FAILED") {
        if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
          await recordWebhookEventTx(tx, {
            provider: data.webhookProvider,
            eventId: data.webhookEventId,
            event: data.webhookEvent,
          });
        }

        return {
          refund: currentRefund,
          alreadyProcessed: true,
        };
      }

      if (currentRefund?.status === "PROCESSED") {
        throw new AppError(
          "Refund was processed while the failure was being handled.",
          409,
        );
      }

      throw new AppError(
        "Refund state changed while processing the failure.",
        409,
      );
    }

    // ========================================
    // RECORD WEBHOOK EVENT
    // ========================================

    if (data.webhookProvider && data.webhookEventId && data.webhookEvent) {
      await recordWebhookEventTx(tx, {
        provider: data.webhookProvider,
        eventId: data.webhookEventId,
        event: data.webhookEvent,
      });
    }

    // ========================================
    // RETURN
    // ========================================

    const finalRefund = await tx.refund.findUniqueOrThrow({
      where: {
        id: refund.id,
      },
    });

    return {
      refund: finalRefund,
      alreadyProcessed: false,
    };
  });
};

// ==========================================
// FIND REFUND FOR RECONCILIATION
// ==========================================

export const findRefundForReconciliation = async (refundId: string) => {
  return prisma.refund.findUnique({
    where: {
      id: refundId,
    },

    include: {
      payment: {
        select: {
          id: true,
          razorpayPaymentId: true,
          status: true,
        },
      },

      order: {
        select: {
          id: true,
          orderNumber: true,
          status: true,
          paymentStatus: true,
        },
      },
    },
  });
};
