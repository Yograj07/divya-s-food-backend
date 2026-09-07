import { prisma } from "../config/database.js";

export const getAdminDashboard = async () => {
  const [
    totalOrders,
    pendingOrders,
    paidOrders,
    totalProducts,
    revenueResult,
    recentOrders,
  ] = await Promise.all([
    prisma.order.count(),

    prisma.order.count({
      where: {
        status: {
          notIn: ["DELIVERED", "CANCELLED"],
        },
      },
    }),

    prisma.order.count({
      where: {
        paymentStatus: "PAID",
      },
    }),

    prisma.product.count({
      where: {
        isActive: true,
      },
    }),

    prisma.order.aggregate({
      where: {
        paymentStatus: "PAID",
      },
      _sum: {
        grandTotal: true,
      },
    }),

    prisma.order.findMany({
      orderBy: {
        createdAt: "desc",
      },
      take: 5,

      select: {
        id: true,
        orderNumber: true,
        trackingId: true,
        grandTotal: true,
        currency: true,
        status: true,
        paymentStatus: true,
        payment: {
          select: {
            method: true,
          },
        },
        createdAt: true,

        address: {
          select: {
            fullName: true,
            email: true,
          },
        },

        items: {
          select: {
            productName: true,
            packName: true,
            quantity: true,
          },
        },

        shipments: {
          select: {
            id: true,
            provider: true,
            status: true,
            awbNumber: true,
          },
          orderBy: {
            createdAt: "desc",
          },
        },
      },
    }),
  ]);

  return {
    stats: {
      totalOrders,
      pendingOrders,
      paidOrders,
      totalProducts,
      totalRevenue: Number(revenueResult._sum.grandTotal ?? 0),
    },

    recentOrders: recentOrders.map((order) => {
      const shipment = order.shipments.find(
        (item) => item.status !== "CANCELLED",
      ) ?? order.shipments[0] ?? null;

      return {
        ...order,
        shipment,
        grandTotal: Number(order.grandTotal),
      };
    }),
  };
};
