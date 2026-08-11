import { prisma } from "../config/database.js";
import type { AdminOrderStatus } from "../types/order.js";
import { isValidOrderStatusTransition } from "../utils/orderStatus.js";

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

export const updateAdminOrderStatus = async ({
  orderId,
  status,
}: {
  orderId: string;
  status: AdminOrderStatus;
}) => {
  const order = await prisma.order.findUnique({
    where: {
      id: orderId,
    },

    select: {
      id: true,
      status: true,
    },
  });

  if (!order) {
    return null;
  }

  const currentStatus = order.status as AdminOrderStatus;

  if (!isValidOrderStatusTransition(currentStatus, status)) {
    throw new InvalidOrderStatusTransitionError(currentStatus, status);
  }

  return prisma.order.update({
    where: {
      id: orderId,
    },

    data: {
      status,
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
