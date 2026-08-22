import { prisma } from "../config/database.js";
import type { AdminOrderStatus } from "../types/order.js";
import { isValidOrderStatusTransition } from "../utils/orderStatus.js";
import { AppError } from "../utils/AppError.js";
import { consumeOrderInventory } from "./inventoryRepository.js";

export interface FindAdminOrdersInput {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  paymentStatus?: string;
}

export const findAdminOrders = async ({
  page,
  limit,
  search,
  status,
  paymentStatus,
}: FindAdminOrdersInput) => {
  const skip = (page - 1) * limit;

  const where = {
    ...(search
      ? {
          OR: [
            {
              orderNumber: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
            {
              trackingId: {
                contains: search,
                mode: "insensitive" as const,
              },
            },
            {
              address: {
                fullName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            },
            {
              address: {
                email: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            },
            {
              address: {
                phone: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            },
          ],
        }
      : {}),

    ...(status
      ? {
          status: status as
            | "ORDER_RECEIVED"
            | "PAYMENT_CONFIRMED"
            | "PACKED"
            | "OUT_FOR_DELIVERY"
            | "DELIVERED"
            | "CANCELLED",
        }
      : {}),

    ...(paymentStatus
      ? {
          paymentStatus: paymentStatus as
            | "PENDING"
            | "CREATED"
            | "PAID"
            | "FAILED"
            | "REFUNDED",
        }
      : {}),
  };

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: {
        createdAt: "desc",
      },
      select: {
        id: true,
        orderNumber: true,
        trackingId: true,
        subtotal: true,
        shipping: true,
        grandTotal: true,
        currency: true,
        status: true,
        paymentStatus: true,
        payment: { select: { method: true } },
        createdAt: true,

        address: {
          select: {
            fullName: true,
            phone: true,
            email: true,
          },
        },

        items: {
          select: {
            id: true,
            productName: true,
            packName: true,
            weight: true,
            quantity: true,
            unitPrice: true,
            subtotal: true,
          },
        },
      },
    }),

    prisma.order.count({
      where,
    }),
  ]);

  return {
    orders,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findAdminOrderById = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    select: {
      id: true,
      orderNumber: true,
      trackingId: true,
      subtotal: true,
      shipping: true,
      grandTotal: true,
      currency: true,
      status: true,
      paymentStatus: true,
      payment: { select: { method: true } },
      createdAt: true,

      address: {
        select: {
          fullName: true,
          phone: true,
          email: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          state: true,
          pinCode: true,
          landmark: true,
        },
      },

      items: {
        select: {
          id: true,
          productName: true,
          packName: true,
          weight: true,
          quantity: true,
          unitPrice: true,
          subtotal: true,
        },
      },
    },
  });
};

export class InvalidOrderStatusTransitionError extends Error {
  constructor(
    public readonly currentStatus: AdminOrderStatus,
    public readonly nextStatus: AdminOrderStatus,
  ) {
    super(`Cannot change order status from ${currentStatus} to ${nextStatus}.`);

    this.name = "InvalidOrderStatusTransitionError";
  }
}

export class InvalidPaymentStatusTransitionError extends Error {
  constructor(
    public readonly paymentStatus: string,
    public readonly nextStatus: AdminOrderStatus,
  ) {
    super(
      `Cannot change order to ${nextStatus} because payment status is ${paymentStatus}.`,
    );

    this.name = "InvalidPaymentStatusTransitionError";
  }
}

export const updateAdminOrderStatus = async ({
  orderId,
  status,
}: {
  orderId: string;
  status: AdminOrderStatus;
}) => {
  return prisma.$transaction(async (tx) => {
  const order = await tx.order.findUnique({
    where: {
      id: orderId,
    },

    select: {
      id: true,
      status: true,
      paymentStatus: true,
      payment: true,
    },
  });

  if (!order) {
    return null;
  }

  const currentStatus = order.status as AdminOrderStatus;

  // ==========================================
  // 1. VALIDATE ORDER STATUS TRANSITION
  // ==========================================

  const paymentMethod = order.payment?.method ?? "ONLINE";

  if (
    paymentMethod === "COD" &&
    currentStatus === "DELIVERED" &&
    status === "DELIVERED" &&
    order.payment?.status === "PAID"
  ) {
    return tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true, orderNumber: true, trackingId: true, subtotal: true,
        shipping: true, grandTotal: true, currency: true, status: true,
        paymentStatus: true, createdAt: true,
        payment: { select: { method: true } },
        address: { select: { fullName: true, phone: true, email: true, addressLine1: true, addressLine2: true, city: true, state: true, pinCode: true, landmark: true } },
        items: { select: { id: true, productName: true, packName: true, weight: true, quantity: true, unitPrice: true, subtotal: true } },
      },
    });
  }

  if (!isValidOrderStatusTransition(currentStatus, status, paymentMethod)) {
    throw new InvalidOrderStatusTransitionError(currentStatus, status);
  }

  // ==========================================
  // 2. PAYMENT MUST BE CONFIRMED
  // ==========================================
  //
  // Admin can only move a paid order through
  // the fulfillment lifecycle.
  //
  // PAYMENT_CONFIRMED itself is NOT an admin
  // transition. It is created by the payment
  // verification/webhook flow.
  //

  if (paymentMethod === "ONLINE" && order.paymentStatus !== "PAID") {
    throw new InvalidPaymentStatusTransitionError(order.paymentStatus, status);
  }

  if (paymentMethod === "COD" && !order.payment) {
    throw new AppError("Cash on Delivery payment record is missing.", 409);
  }

  if (paymentMethod === "COD" && status === "DELIVERED") {
    if (!order.payment || order.payment.status !== "PENDING") {
      throw new InvalidPaymentStatusTransitionError(
        order.payment?.status ?? "MISSING",
        status,
      );
    }

    const paymentUpdate = await tx.payment.updateMany({
      where: { id: order.payment.id, method: "COD", status: "PENDING" },
      data: { status: "PAID", paidAt: new Date() },
    });

    if (paymentUpdate.count !== 1) {
      throw new AppError("Cash on Delivery payment state changed while processing delivery.", 409);
    }

    await consumeOrderInventory(tx, orderId);
  }

  // ==========================================
  // 3. UPDATE ORDER STATUS
  // ==========================================

  return tx.order.update({
    where: {
      id: orderId,
    },

    data: {
      status,

      ...(paymentMethod === "COD" && status === "DELIVERED"
        ? { paymentStatus: "PAID" }
        : {}),

      statusHistory: {
        create: {
          status,
          note: `Order status updated to ${status}.`,
        },
      },
    },

    select: {
      id: true,
      orderNumber: true,
      trackingId: true,
      subtotal: true,
      shipping: true,
      grandTotal: true,
      currency: true,
      status: true,
      paymentStatus: true,
      payment: { select: { method: true } },
      createdAt: true,

      address: {
        select: {
          fullName: true,
          phone: true,
          email: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          state: true,
          pinCode: true,
          landmark: true,
        },
      },

      items: {
        select: {
          id: true,
          productName: true,
          packName: true,
          weight: true,
          quantity: true,
          unitPrice: true,
          subtotal: true,
        },
      },
    },
  });
  });
};
