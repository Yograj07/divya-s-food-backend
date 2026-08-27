import { prisma } from "../config/database.js";

// ==========================================
// FIND ADMIN ORDERS
// ==========================================

export const findAdminOrders = async ({
  page,
  limit,
  search,
  status,
  paymentStatus,
}: {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  paymentStatus?: string;
}) => {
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
          ],
        }
      : {}),

    ...(status
      ? {
          status: status as any,
        }
      : {}),

    ...(paymentStatus
      ? {
          paymentStatus: paymentStatus as any,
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

      include: {
        // ======================================
        // CUSTOMER ADDRESS
        // ======================================

        address: true,

        // ======================================
        // PAYMENT
        // ======================================

        payment: true,

        // ======================================
        // SHIPMENT
        // ======================================

        shipment: {
          include: {
            statusHistory: {
              orderBy: {
                createdAt: "desc",
              },
            },
          },
        },

        // ======================================
        // ORDER ITEMS
        // ======================================

        items: true,
      },
    }),

    prisma.order.count({
      where,
    }),
  ]);

  // ==========================================
  // IMPORTANT
  // ==========================================
  //
  // Frontend AdminOrdersResponse expects:
  //
  // {
  //   orders,
  //   total,
  //   page,
  //   limit,
  //   totalPages
  // }
  //
  // NOT:
  //
  // {
  //   orders,
  //   pagination: {...}
  // }
  //
  // ==========================================

  return {
    orders,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

// ==========================================
// GET ADMIN ORDER BY ID
// ==========================================

export const findAdminOrderById = async (
  orderId: string,
) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      // ======================================
      // CUSTOMER ADDRESS
      // ======================================

      address: true,

      // ======================================
      // PAYMENT
      // ======================================

      payment: true,

      // ======================================
      // ORDER ITEMS
      // ======================================

      items: {
        orderBy: {
          id: "asc",
        },
      },

      // ======================================
      // SHIPMENT
      // ======================================

      shipment: {
        include: {
          statusHistory: {
            orderBy: {
              createdAt: "desc",
            },
          },
        },
      },

      // ======================================
      // ORDER STATUS HISTORY
      // ======================================

      statusHistory: {
        orderBy: {
          createdAt: "desc",
        },
      },

      // ======================================
      // REFUNDS
      // ======================================

      refunds: {
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });
};
