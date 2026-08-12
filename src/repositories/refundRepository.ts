import { prisma } from "../config/database.js";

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

export const findRefundByRazorpayRefundId = async (
  razorpayRefundId: string,
) => {
  return prisma.refund.findUnique({
    where: {
      razorpayRefundId,
    },
  });
};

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

  console.log("[REFUND WEBHOOK] Existing refund:", {
    id: refund.id,
    razorpayRefundId: refund.razorpayRefundId,
    status: refund.status,
    processedAt: refund.processedAt,
  });

  // ----------------------------------------
  // Already processed
  // ----------------------------------------

  if (refund.status === "PROCESSED") {
    console.log("[REFUND WEBHOOK] Refund already processed.");

    return {
      refund,
      alreadyProcessed: true,
    };
  }

  // ----------------------------------------
  // Process refund
  // ----------------------------------------

  const result = await prisma.$transaction(async (tx) => {
    const updatedRefund = await tx.refund.update({
      where: {
        id: refund.id,
      },

      data: {
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    await tx.payment.update({
      where: {
        id: refund.paymentId,
      },

      data: {
        status: "REFUNDED",
      },
    });

    return updatedRefund;
  });

  console.log("[REFUND WEBHOOK] Refund processed.");

  return {
    refund: result,
    alreadyProcessed: false,
  };
};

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

  // ----------------------------------------
  // Idempotency
  // ----------------------------------------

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
