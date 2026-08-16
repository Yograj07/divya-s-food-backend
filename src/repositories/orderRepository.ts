import { prisma } from "../config/database.js";

// ==========================================
// FIND ACTIVE PRODUCT PACK
// ==========================================

export const findActivePackById = async (packId: number) => {
  return prisma.productPack.findFirst({
    where: {
      id: packId,
      isActive: true,
    },

    include: {
      product: true,
    },
  });
};

// ==========================================
// FIND ACTIVE PRODUCT PACKS
// ==========================================
//
// Used for multi-item cart checkout.
//
// Only active packs are returned.
// Product information is included because
// OrderItem stores a snapshot of product data.
//

export const findActivePacksByIds = async (packIds: number[]) => {
  return prisma.productPack.findMany({
    where: {
      id: {
        in: packIds,
      },

      isActive: true,
    },

    include: {
      product: true,
    },
  });
};

// ==========================================
// FIND ORDER FOR PAYMENT RETRY
// ==========================================

export const findOrderForPaymentRetry = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      address: true,

      items: {
        include: {
          product: true,
          pack: true,
        },
      },

      payment: true,
    },
  });
};

// ==========================================
// CREATE ORDER
// ==========================================

export const createOrder = async (data: {
  orderNumber: string;
  trackingId: string;

  address: {
    fullName: string;
    phone: string;
    email: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    pinCode: string;
    landmark?: string;
  };

  subtotal: number;
  shipping: number;
  grandTotal: number;
  currency: string;

  items: Array<{
    productId: number;
    packId: number;

    productName: string;
    packName: string;
    weight: string;

    quantity: number;
    unitPrice: number;
    subtotal: number;
  }>;
}) => {
  return prisma.$transaction(async (tx) => {
    // ========================================
    // ADDRESS
    // ========================================

    const address = await tx.address.create({
      data: data.address,
    });

    // ========================================
    // ORDER
    // ========================================

    const order = await tx.order.create({
      data: {
        orderNumber: data.orderNumber,
        trackingId: data.trackingId,

        addressId: address.id,

        subtotal: data.subtotal,
        shipping: data.shipping,
        grandTotal: data.grandTotal,

        currency: data.currency,

        // ======================================
        // MULTIPLE ORDER ITEMS
        // ======================================

        items: {
          create: data.items.map((item) => ({
            productId: item.productId,
            packId: item.packId,

            productName: item.productName,
            packName: item.packName,
            weight: item.weight,

            quantity: item.quantity,

            unitPrice: item.unitPrice,
            subtotal: item.subtotal,
          })),
        },

        // ======================================
        // INITIAL STATUS
        // ======================================

        statusHistory: {
          create: {
            status: "ORDER_RECEIVED",
            note: "Order created successfully.",
          },
        },
      },

      include: {
        address: true,
        items: true,
        statusHistory: true,
      },
    });

    return order;
  });
};

// ==========================================
// FIND ORDER CONFIRMATION
// ==========================================

export const findOrderConfirmationById = async (orderId: string) => {
  return prisma.order.findUnique({
    where: {
      id: orderId,
    },

    include: {
      address: true,
      items: true,
    },
  });
};

// ==========================================
// FIND ORDERS FOR TRACKING
// ==========================================

export const findOrdersForTracking = async (input: {
  trackingId?: string;
  phone?: string;
  email?: string;
}) => {
  let where;

  if (input.trackingId) {
    where = {
      trackingId: input.trackingId,
    };
  } else if (input.phone) {
    where = {
      address: {
        phone: input.phone,
      },
    };
  } else if (input.email) {
    where = {
      address: {
        email: input.email,
      },
    };
  } else {
    return [];
  }

  return prisma.order.findMany({
    where,

    include: {
      address: true,

      items: true,

      statusHistory: {
        orderBy: {
          createdAt: "asc",
        },
      },
    },

    orderBy: {
      createdAt: "desc",
    },
  });
};
