import { prisma } from "../config/database.js";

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
  return prisma.refund.create({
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
// This function is used by:
//
// 1. Razorpay refund.processed webhook
// 2. Admin refund reconciliation
//
// Final state:
//
// Refund  -> PROCESSED
// Payment -> REFUNDED
// Order   -> CANCELLED
// Order.paymentStatus -> REFUNDED
//
// Everything is updated inside ONE transaction.
//

export const markRefundProcessedByRazorpayId = async (
  razorpayRefundId: string,
) => {
  const refund = await prisma.refund.findUnique({
    where: {
      razorpayRefundId,
    },
  });

  if (!refund) {
    return null;
  }

  console.log("[REFUND] Existing refund:", {
    id: refund.id,
    razorpayRefundId: refund.razorpayRefundId,
    status: refund.status,
    processedAt: refund.processedAt,
  });

  // ==========================================
  // ALREADY PROCESSED
  // ==========================================

  if (refund.status === "PROCESSED") {
    console.log(
      "[REFUND] Refund already processed. Synchronizing related records.",
    );

    const result = await prisma.$transaction(async (tx) => {
      const updatedPayment = await tx.payment.update({
        where: {
          id: refund.paymentId,
        },

        data: {
          status: "REFUNDED",
        },
      });

      const updatedOrder = await tx.order.update({
        where: {
          id: refund.orderId,
        },

        data: {
          paymentStatus: "REFUNDED",
        },
      });

      return {
        payment: updatedPayment,
        order: updatedOrder,
      };
    });

    return {
      refund,
      alreadyProcessed: true,
      synchronized: true,
      payment: result.payment,
      order: result.order,
    };
  }

  // ==========================================
  // PROCESS REFUND
  // ==========================================

  const result = await prisma.$transaction(async (tx) => {
    // --------------------------------------
    // 1. Update refund
    // --------------------------------------

    const updatedRefund = await tx.refund.update({
      where: {
        id: refund.id,
      },

      data: {
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    // --------------------------------------
    // 2. Update payment
    // --------------------------------------

    await tx.payment.update({
      where: {
        id: refund.paymentId,
      },

      data: {
        status: "REFUNDED",
      },
    });

    // --------------------------------------
    // 3. Update order payment status
    // --------------------------------------

    await tx.order.update({
      where: {
        id: refund.orderId,
      },

      data: {
        paymentStatus: "REFUNDED",
      },
    });

    return updatedRefund;
  });

  console.log("[REFUND] Refund processed successfully.", {
    refundId: result.id,
    razorpayRefundId,
    orderId: refund.orderId,
    paymentId: refund.paymentId,
  });

  return {
    refund: result,
    alreadyProcessed: false,
  };
};

// ==========================================
// MARK REFUND FAILED
// ==========================================
//
// IMPORTANT:
//
// A failed refund does NOT mean the payment was
// refunded.
//
// Therefore:
//
// Refund  -> FAILED
// Payment -> remains PAID
// Order   -> remains CANCELLED
// PaymentStatus -> remains PAID
//
// Manual review/retry can happen afterward.
//

export const markRefundFailedByRazorpayId = async (
  razorpayRefundId: string,
) => {
  const refund = await prisma.refund.findUnique({
    where: {
      razorpayRefundId,
    },
  });

  if (!refund) {
    return null;
  }

  // ==========================================
  // IDEMPOTENCY
  // ==========================================

  if (refund.status === "FAILED") {
    return {
      refund,
      alreadyProcessed: true,
    };
  }

  const updatedRefund = await prisma.refund.update({
    where: {
      id: refund.id,
    },

    data: {
      status: "FAILED",
    },
  });

  return {
    refund: updatedRefund,
    alreadyProcessed: false,
  };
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
