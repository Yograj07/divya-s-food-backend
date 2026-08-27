import { prisma } from "../config/database.js";
import { AppError } from "../utils/AppError.js";
import { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";

const INVENTORY_RESERVATION_MINUTES = 15;

// ==========================================
// FIND ACTIVE PRODUCT PACK
// ==========================================

export const findActivePackById = async (
  packId: number,
) => {
  return prisma.productPack.findFirst({
    where: {
      id: packId,
      isActive: true,
      product: {
        isActive: true,
      },
    },
    include: {
      product: true,
    },
  });
};

// ==========================================
// FIND ACTIVE PRODUCT PACKS
// ==========================================

export const findActivePacksByIds = async (
  packIds: number[],
) => {
  return prisma.productPack.findMany({
    where: {
      id: {
        in: packIds,
      },
      isActive: true,
      product: {
        isActive: true,
      },
    },
    include: {
      product: true,
    },
  });
};

// ==========================================
// FIND ORDER FOR PAYMENT RETRY
// ==========================================

export const findOrderForPaymentRetry = async (
  orderId: string,
) => {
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
// RESERVE PACK STOCK
// ==========================================

const reservePackStock = async (
  tx: TransactionClient,
  packId: number,
  quantity: number,
) => {
  const affectedRows =
    await tx.$executeRaw`
      UPDATE "product_packs"
      SET
        "reservedQuantity" =
          "reservedQuantity" + ${quantity}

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

  paymentMethod: "ONLINE" | "COD";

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
      await reservePackStock(
        tx,
        item.packId,
        item.quantity,
      );
    }

    // ========================================
    // 2. RESERVATION EXPIRY
    // ========================================

    const expiresAt = new Date(
      Date.now() +
        INVENTORY_RESERVATION_MINUTES *
          60 *
          1000,
    );

    // ========================================
    // 3. ADDRESS
    // ========================================

    const address =
      await tx.address.create({
        data: data.address,
      });

    // ========================================
    // 4. CREATE ORDER
    // ========================================

    const order =
      await tx.order.create({
        data: {
          orderNumber:
            data.orderNumber,

          trackingId:
            data.trackingId,

          addressId:
            address.id,

          subtotal:
            data.subtotal,

          shipping:
            data.shipping,

          grandTotal:
            data.grandTotal,

          currency:
            data.currency,

          items: {
            create:
              data.items.map(
                (item) => ({
                  productId:
                    item.productId,

                  packId:
                    item.packId,

                  productName:
                    item.productName,

                  packName:
                    item.packName,

                  weight:
                    item.weight,

                  quantity:
                    item.quantity,

                  unitPrice:
                    item.unitPrice,

                  subtotal:
                    item.subtotal,
                }),
              ),
          },

          statusHistory: {
            create: {
              status:
                "ORDER_RECEIVED",

              note:
                data.paymentMethod ===
                "COD"
                  ? "COD order created successfully."
                  : "Order created successfully.",
            },
          },

          ...(data.paymentMethod ===
          "COD"
            ? {
                payment: {
                  create: {
                    provider: "cod",
                    method: "COD",
                    amount:
                      data.grandTotal,
                    currency:
                      data.currency,
                    status: "PENDING",
                  },
                },
              }
            : {}),
        },

        include: {
          address: true,
          items: true,
          payment: true,
          statusHistory: true,
        },
      });

    // ========================================
    // 5. CREATE INVENTORY RESERVATIONS
    // ========================================

    await tx.inventoryReservation.createMany({
      data: data.items.map(
        (item) => ({
          orderId:
            order.id,

          packId:
            item.packId,

          quantity:
            item.quantity,

          status:
            "RESERVED",

          expiresAt,
        }),
      ),
    });

    // ========================================
    // 6. RETURN CURRENT ORDER
    // ========================================

    return tx.order.findUniqueOrThrow({
      where: {
        id: order.id,
      },

      include: {
        address: true,
        items: true,
        payment: true,
        statusHistory: true,
      },
    });
  });
};

// ==========================================
// CONSUME ORDER INVENTORY
// ==========================================
//
// Existing function used by:
// - adminOrderRepository
// - paymentRepository
//
// This function preserves the existing
// application API.
//
// RESERVED
//    ↓
// CONSUMED
//
// stockQuantity decreases
// reservedQuantity decreases
// ==========================================

export const consumeOrderInventory = async (
  tx: TransactionClient,
  orderId: string,
) => {
  return consumeOrderInventoryTx(
    tx,
    orderId,
  );
};

// ==========================================
// CONSUME ORDER INVENTORY — TRANSACTION
// ==========================================
//
// Used when inventory consumption must happen
// inside an existing transaction.
// ==========================================

export const consumeOrderInventoryTx = async (
  tx: TransactionClient,
  orderId: string,
) => {
  const reservations =
    await tx.inventoryReservation.findMany({
      where: {
        orderId,
        status: "RESERVED",
      },
    });

  // ========================================
  // NO ACTIVE RESERVATION
  // ========================================

  if (reservations.length === 0) {
    return [];
  }

  const consumedReservations = [];

  // ========================================
  // CONSUME EACH RESERVATION
  // ========================================

  for (const reservation of reservations) {
    const affectedRows =
      await tx.$executeRaw`
        UPDATE "product_packs"
        SET
          "stockQuantity" =
            "stockQuantity" - ${reservation.quantity},

          "reservedQuantity" =
            "reservedQuantity" - ${reservation.quantity}

        WHERE "id" = ${reservation.packId}

          AND "stockQuantity" >= ${reservation.quantity}

          AND "reservedQuantity" >= ${reservation.quantity}
      `;

    if (affectedRows !== 1) {
      throw new AppError(
        "Unable to consume inventory because the available stock state is invalid.",
        409,
      );
    }

    const consumed =
      await tx.inventoryReservation.update({
        where: {
          id: reservation.id,
        },

        data: {
          status: "CONSUMED",
        },
      });

    consumedReservations.push(
      consumed,
    );
  }

  return consumedReservations;
};

// ==========================================
// RELEASE ORDER INVENTORY — TRANSACTION
// ==========================================
//
// Used when an order/shipment is:
//
// - RTO
// - CANCELLED
//
// RESERVED
//    ↓
// RELEASED
//
// stockQuantity remains unchanged.
// reservedQuantity decreases.
// ==========================================

export const releaseOrderInventoryTx = async (
  tx: TransactionClient,
  orderId: string,
) => {
  const reservations =
    await tx.inventoryReservation.findMany({
      where: {
        orderId,
        status: "RESERVED",
      },
    });

  // ========================================
  // NO ACTIVE RESERVATION
  // ========================================

  if (reservations.length === 0) {
    return [];
  }

  const releasedReservations = [];

  // ========================================
  // RELEASE EACH RESERVATION
  // ========================================

  for (const reservation of reservations) {
    const affectedRows =
      await tx.$executeRaw`
        UPDATE "product_packs"
        SET
          "reservedQuantity" =
            "reservedQuantity" - ${reservation.quantity}

        WHERE "id" = ${reservation.packId}
          AND "reservedQuantity" >= ${reservation.quantity}
      `;

    if (affectedRows !== 1) {
      throw new AppError(
        "Unable to release inventory because the reserved stock state is invalid.",
        409,
      );
    }

    const released =
      await tx.inventoryReservation.update({
        where: {
          id: reservation.id,
        },

        data: {
          status: "RELEASED",
        },
      });

    releasedReservations.push(
      released,
    );
  }

  return releasedReservations;
};

// ==========================================
// FIND ORDER CONFIRMATION
// ==========================================

export const findOrderConfirmationById =
  async (
    orderId: string,
  ) => {
    return prisma.order.findUnique({
      where: {
        id: orderId,
      },

      include: {
        address: true,
        items: true,
        payment: true,
      },
    });
  };

// ==========================================
// FIND ORDERS FOR TRACKING
// ==========================================

export const findOrdersForTracking = async (
  input: {
    trackingId?: string;
    phone?: string;
    email?: string;
  },
) => {
  let where;

  if (input.trackingId) {
    where = {
      trackingId:
        input.trackingId,
    };
  } else if (input.phone) {
    where = {
      address: {
        phone:
          input.phone,
      },
    };
  } else if (input.email) {
    where = {
      address: {
        email:
          input.email,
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