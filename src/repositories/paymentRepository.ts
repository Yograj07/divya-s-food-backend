import { prisma } from "../config/database.js";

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

export const createPayment = async (data: {
  orderId: string;
  razorpayOrderId: string;
  amount: number;
  currency: string;
}) => {
  return prisma.payment.create({
    data: {
      orderId: data.orderId,
      provider: "razorpay",

      razorpayOrderId: data.razorpayOrderId,

      amount: data.amount,
      currency: data.currency,

      status: "CREATED",
    },
  });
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
      throw new Error("Payment record not found.");
    }

    if (payment.status === "PAID") {
      throw new Error("Payment has already been completed.");
    }

    if (payment.status === "REFUNDED") {
      throw new Error("Payment has already been refunded.");
    }

    const updatedPayment = await tx.payment.update({
      where: {
        id: payment.id,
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

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "PENDING",
      },
    });

    return updatedPayment;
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
    const payment = await tx.payment.update({
      where: {
        id: data.paymentId,
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        razorpaySignature: data.razorpaySignature,

        status: "PAID",

        paidAt: new Date(),
      },
    });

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

    return payment;
  });
};

// ==========================================
// MARK PAYMENT AS PAID FROM WEBHOOK
// ==========================================

export const markPaymentAsPaidFromWebhook = async (data: {
  paymentId: string;
  razorpayPaymentId: string;
}) => {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new Error("Payment record not found.");
    }

    if (payment.status === "PAID") {
      return payment;
    }

    if (payment.status === "REFUNDED") {
      return payment;
    }

    const updatedPayment = await tx.payment.update({
      where: {
        id: payment.id,
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        status: "PAID",

        paidAt: new Date(),
      },
    });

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

    return updatedPayment;
  });
};

// ==========================================
// MARK PAYMENT AS FAILED FROM WEBHOOK
// ==========================================

export const markPaymentAsFailedFromWebhook = async (data: {
  paymentId: string;
  razorpayPaymentId: string;
}) => {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: {
        id: data.paymentId,
      },
    });

    if (!payment) {
      throw new Error("Payment record not found.");
    }

    if (payment.status === "PAID" || payment.status === "REFUNDED") {
      return payment;
    }

    const updatedPayment = await tx.payment.update({
      where: {
        id: payment.id,
      },

      data: {
        razorpayPaymentId: data.razorpayPaymentId,

        status: "FAILED",
      },
    });

    await tx.order.update({
      where: {
        id: payment.orderId,
      },

      data: {
        paymentStatus: "FAILED",
      },
    });

    return updatedPayment;
  });
};
