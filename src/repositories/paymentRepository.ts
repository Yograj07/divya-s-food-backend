import { Prisma } from "../generated/prisma/client.js";

import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";

import { consumeOrderInventory } from "./inventoryRepository.js";
import { recordWebhookEventTx } from "./webhookRepository.js";

// ==========================================
// FIND ORDER
// ==========================================

export const findOrderById = async (
  orderId: string,
) => {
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
// CREATE ONLINE PAYMENT
// ==========================================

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

        method: "ONLINE",

        razorpayOrderId:
          data.razorpayOrderId,

        amount: data.amount,

        currency: data.currency,

        status: "CREATED",
      },
    });
  } catch (error) {
    if (
      error instanceof
        Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const existingPayment =
        await prisma.payment.findUnique({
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

export const findPaymentByRazorpayOrderId =
  async (
    razorpayOrderId: string,
  ) => {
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

export const findPaymentByRazorpayPaymentId =
  async (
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
// RESET FAILED ONLINE PAYMENT
// ==========================================

export const resetFailedPaymentForRetry =
  async (data: {
    paymentId: string;
    razorpayOrderId: string;
    amount: number;
    currency: string;
  }) => {
    return prisma.$transaction(
      async (tx) => {
        const payment =
          await tx.payment.findUnique({
            where: {
              id: data.paymentId,
            },
          });

        if (!payment) {
          throw new AppError(
            "Payment record not found.",
            404,
          );
        }

        if (
          payment.method !== "ONLINE"
        ) {
          throw new AppError(
            "Only online payments can be retried.",
            409,
          );
        }

        if (
          payment.status === "PAID"
        ) {
          throw new AppError(
            "Payment has already been completed.",
            409,
          );
        }

        if (
          payment.status === "REFUNDED"
        ) {
          throw new AppError(
            "Payment has already been refunded.",
            409,
          );
        }

        if (
          payment.status === "CREATED"
        ) {
          if (
            payment.razorpayOrderId !==
            data.razorpayOrderId
          ) {
            throw new AppError(
              "Payment retry is using a different Razorpay order.",
              409,
            );
          }

          return payment;
        }

        if (
          payment.status !== "FAILED"
        ) {
          throw new AppError(
            `Payment cannot be retried from ${payment.status} status.`,
            409,
          );
        }

        const updatedPayment =
          await tx.payment.updateMany({
            where: {
              id: payment.id,
              method: "ONLINE",
              status: "FAILED",
            },

            data: {
              razorpayOrderId:
                data.razorpayOrderId,

              razorpayPaymentId:
                null,

              razorpaySignature:
                null,

              amount:
                data.amount,

              currency:
                data.currency,

              status: "CREATED",

              paidAt: null,
            },
          });

        if (
          updatedPayment.count !== 1
        ) {
          const currentPayment =
            await tx.payment.findUnique({
              where: {
                id: payment.id,
              },
            });

          if (
            currentPayment?.status ===
              "CREATED" &&
            currentPayment.razorpayOrderId ===
              data.razorpayOrderId
          ) {
            return currentPayment;
          }

          throw new AppError(
            "Payment state changed while processing the retry.",
            409,
          );
        }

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
      },
    );
  };

// ==========================================
// MARK PAYMENT AS PAID
// ==========================================

export const markPaymentAsPaid =
  async (data: {
    paymentId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) => {
    return prisma.$transaction(
      async (tx) => {
        const payment =
          await tx.payment.findUnique({
            where: {
              id: data.paymentId,
            },
          });

        if (!payment) {
          throw new AppError(
            "Payment record not found.",
            404,
          );
        }

        if (
          payment.method !== "ONLINE"
        ) {
          throw new AppError(
            "This payment is not an online payment.",
            409,
          );
        }

        if (
          payment.status === "PAID"
        ) {
          if (
            payment.razorpayPaymentId &&
            payment.razorpayPaymentId !==
              data.razorpayPaymentId
          ) {
            throw new AppError(
              "Payment has already been completed with a different payment ID.",
              409,
            );
          }

          return payment;
        }

        if (
          payment.status ===
          "REFUNDED"
        ) {
          throw new AppError(
            "Payment has already been refunded.",
            400,
          );
        }

        if (
          payment.status !==
          "CREATED"
        ) {
          throw new AppError(
            `Payment cannot transition from ${payment.status} to PAID.`,
            409,
          );
        }

        const updatedPayment =
          await tx.payment.updateMany({
            where: {
              id: payment.id,
              method: "ONLINE",
              status: "CREATED",
            },

            data: {
              razorpayPaymentId:
                data.razorpayPaymentId,

              razorpaySignature:
                data.razorpaySignature,

              status: "PAID",

              paidAt: new Date(),
            },
          });

        if (
          updatedPayment.count !== 1
        ) {
          const currentPayment =
            await tx.payment.findUnique({
              where: {
                id: payment.id,
              },
            });

          if (
            currentPayment?.status ===
              "PAID" &&
            currentPayment.razorpayPaymentId ===
              data.razorpayPaymentId
          ) {
            return currentPayment;
          }

          throw new AppError(
            "Payment state changed while processing the payment.",
            409,
          );
        }

        await consumeOrderInventory(
          tx,
          payment.orderId,
        );

        await tx.order.update({
          where: {
            id: payment.orderId,
          },

          data: {
            paymentStatus: "PAID",

            status:
              "PAYMENT_CONFIRMED",

            statusHistory: {
              create: {
                status:
                  "PAYMENT_CONFIRMED",

                note:
                  "Payment verified successfully.",
              },
            },
          },
        });

        return tx.payment.findUniqueOrThrow(
          {
            where: {
              id: payment.id,
            },
          },
        );
      },
    );
  };

// ==========================================
// MARK PAYMENT AS PAID FROM WEBHOOK
// ==========================================

export const markPaymentAsPaidFromWebhook =
  async (data: {
    paymentId: string;
    razorpayPaymentId: string;

    webhookProvider: string;
    webhookEventId: string;
    webhookEvent: string;
  }) => {
    return prisma.$transaction(
      async (tx) => {
        const existingWebhookEvent =
          await tx.webhookEvent.findUnique({
            where: {
              provider_eventId: {
                provider:
                  data.webhookProvider,
                eventId:
                  data.webhookEventId,
              },
            },
          });

        if (existingWebhookEvent) {
          return null;
        }

        const payment =
          await tx.payment.findUnique({
            where: {
              id: data.paymentId,
            },
          });

        if (!payment) {
          throw new AppError(
            "Payment record not found.",
            404,
          );
        }

        if (
          payment.method !== "ONLINE"
        ) {
          throw new AppError(
            "COD payment cannot be updated by Razorpay webhook.",
            409,
          );
        }

        if (
          payment.status === "PAID"
        ) {
          if (
            payment.razorpayPaymentId &&
            payment.razorpayPaymentId !==
              data.razorpayPaymentId
          ) {
            throw new AppError(
              "Payment has already been completed with a different payment ID.",
              409,
            );
          }

          await recordWebhookEventTx(
            tx,
            {
              provider:
                data.webhookProvider,
              eventId:
                data.webhookEventId,
              event:
                data.webhookEvent,
            },
          );

          return payment;
        }

        if (
          payment.status ===
          "REFUNDED"
        ) {
          throw new AppError(
            "Payment has already been refunded.",
            409,
          );
        }

        if (
          payment.status !==
          "CREATED"
        ) {
          throw new AppError(
            `Payment cannot transition from ${payment.status} to PAID.`,
            409,
          );
        }

        const updatedPayment =
          await tx.payment.updateMany({
            where: {
              id: payment.id,
              method: "ONLINE",
              status: "CREATED",
            },

            data: {
              razorpayPaymentId:
                data.razorpayPaymentId,

              status: "PAID",

              paidAt: new Date(),
            },
          });

        if (
          updatedPayment.count !== 1
        ) {
          const currentPayment =
            await tx.payment.findUnique({
              where: {
                id: payment.id,
              },
            });

          if (
            currentPayment?.status ===
              "PAID" &&
            currentPayment.razorpayPaymentId ===
              data.razorpayPaymentId
          ) {
            await recordWebhookEventTx(
              tx,
              {
                provider:
                  data.webhookProvider,
                eventId:
                  data.webhookEventId,
                event:
                  data.webhookEvent,
              },
            );

            return currentPayment;
          }

          throw new AppError(
            "Payment state changed while processing the payment.",
            409,
          );
        }

        await consumeOrderInventory(
          tx,
          payment.orderId,
        );

        await tx.order.update({
          where: {
            id: payment.orderId,
          },

          data: {
            paymentStatus: "PAID",

            status:
              "PAYMENT_CONFIRMED",

            statusHistory: {
              create: {
                status:
                  "PAYMENT_CONFIRMED",

                note:
                  "Payment confirmed by Razorpay webhook.",
              },
            },
          },
        });

        await recordWebhookEventTx(
          tx,
          {
            provider:
              data.webhookProvider,
            eventId:
              data.webhookEventId,
            event:
              data.webhookEvent,
          },
        );

        return tx.payment.findUniqueOrThrow(
          {
            where: {
              id: payment.id,
            },
          },
        );
      },
    );
  };

// ==========================================
// MARK PAYMENT FAILED FROM WEBHOOK
// ==========================================

export const markPaymentAsFailedFromWebhook =
  async (data: {
    paymentId: string;
    razorpayPaymentId: string;

    webhookProvider: string;
    webhookEventId: string;
    webhookEvent: string;
  }) => {
    return prisma.$transaction(
      async (tx) => {
        const existingWebhookEvent =
          await tx.webhookEvent.findUnique({
            where: {
              provider_eventId: {
                provider:
                  data.webhookProvider,
                eventId:
                  data.webhookEventId,
              },
            },
          });

        if (existingWebhookEvent) {
          return null;
        }

        const payment =
          await tx.payment.findUnique({
            where: {
              id: data.paymentId,
            },
          });

        if (!payment) {
          throw new AppError(
            "Payment record not found.",
            404,
          );
        }

        if (
          payment.method !== "ONLINE"
        ) {
          throw new AppError(
            "COD payment cannot be updated by Razorpay webhook.",
            409,
          );
        }

        if (
          payment.status === "PAID" ||
          payment.status ===
            "REFUNDED"
        ) {
          await recordWebhookEventTx(
            tx,
            {
              provider:
                data.webhookProvider,
              eventId:
                data.webhookEventId,
              event:
                data.webhookEvent,
            },
          );

          return payment;
        }

        if (
          payment.status === "FAILED"
        ) {
          if (
            payment.razorpayPaymentId &&
            payment.razorpayPaymentId !==
              data.razorpayPaymentId
          ) {
            throw new AppError(
              "Payment has already failed with a different payment ID.",
              409,
            );
          }

          await recordWebhookEventTx(
            tx,
            {
              provider:
                data.webhookProvider,
              eventId:
                data.webhookEventId,
              event:
                data.webhookEvent,
            },
          );

          return payment;
        }

        if (
          payment.status !==
          "CREATED"
        ) {
          throw new AppError(
            `Payment cannot transition from ${payment.status} to FAILED.`,
            409,
          );
        }

        const updatedPayment =
          await tx.payment.updateMany({
            where: {
              id: payment.id,
              method: "ONLINE",
              status: "CREATED",
            },

            data: {
              razorpayPaymentId:
                data.razorpayPaymentId,

              status: "FAILED",
            },
          });

        if (
          updatedPayment.count !== 1
        ) {
          throw new AppError(
            "Payment state changed while processing the payment.",
            409,
          );
        }

        await tx.order.update({
          where: {
            id: payment.orderId,
          },

          data: {
            paymentStatus:
              "FAILED",
          },
        });

        await recordWebhookEventTx(
          tx,
          {
            provider:
              data.webhookProvider,
            eventId:
              data.webhookEventId,
            event:
              data.webhookEvent,
          },
        );

        return tx.payment.findUniqueOrThrow(
          {
            where: {
              id: payment.id,
            },
          },
        );
      },
    );
  };