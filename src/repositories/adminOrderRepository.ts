import { prisma } from "../config/database.js";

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
