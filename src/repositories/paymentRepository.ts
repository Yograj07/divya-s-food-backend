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
