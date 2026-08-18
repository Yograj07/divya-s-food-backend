import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";

const INVENTORY_RESERVATION_MINUTES = 15;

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
// RESERVE INVENTORY
// ==========================================
//
// Atomically reserves stock for an order.
//
// stockQuantity NOT decrease
// here. The inventory remains physically available
// until payment succeeds.
//
// available stock:
// stockQuantity - reservedQuantity
//

const reservePackStock = async (
  tx: Parameters<typeof prisma.$transaction>[0] extends (
    arg: infer T,
  ) => unknown
    ? T
    : never,
  packId: number,
  quantity: number,
) => {
  const affectedRows = await tx.$executeRaw`
    UPDATE "product_packs"
    SET "reservedQuantity" = "reservedQuantity" + ${quantity}
    WHERE "id" = ${packId}
      AND "isActive" = true
      AND "stockQuantity" - "reservedQuantity" >= ${quantity}
  `;

  if (affectedRows !== 1) {
    throw new AppError(
      "The selected product pack does not have enough stock.",
      409,
    );
  }
};

// ==========================================
// CREATE ORDER
// ==========================================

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
    // 1. RESERVE INVENTORY
    // ========================================

    for (const item of data.items) {
      await reservePackStock(tx, item.packId, item.quantity);
    }

    // ========================================
    // 2. RESERVATION EXPIRY
    // ========================================

    const expiresAt = new Date(
      Date.now() + INVENTORY_RESERVATION_MINUTES * 60 * 1000,
    );

    // ========================================
    // 3. ADDRESS
    // ========================================

    const address = await tx.address.create({
      data: data.address,
    });

    // ========================================
    // 4. ORDER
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

    // ========================================
    // 5. CREATE INVENTORY RESERVATIONS
    // ========================================

    await tx.inventoryReservation.createMany({
      data: data.items.map((item) => ({
        orderId: order.id,
        packId: item.packId,
        quantity: item.quantity,
        status: "RESERVED",
        expiresAt,
      })),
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
