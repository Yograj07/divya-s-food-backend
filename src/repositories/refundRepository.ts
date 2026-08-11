import { prisma } from "../config/database.js";

export const findRefundableOrder = async (
  orderId: string,
) => {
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

export const markRefundProcessed = async (data: {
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

    return refund;
  });
};

export const markRefundFailed = async (data: {
  refundId: string;
  razorpayRefundId?: string;
}) => {
  return prisma.refund.update({
    where: {
      id: data.refundId,
    },

    data: {
      razorpayRefundId: data.razorpayRefundId,
      status: "FAILED",
    },
  });
};