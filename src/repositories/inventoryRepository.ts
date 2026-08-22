import type { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";

import { AppError } from "../utils/AppError.js";
import { prisma } from "../config/database.js";

// ==========================================
// CONSUME ORDER INVENTORY
// ==========================================
//
// RESERVED
//    ↓
// CONSUMED
//
// stockQuantity decreases.
// reservedQuantity decreases.
//
// This operation is idempotent.
//
// ==========================================

export const consumeOrderInventory = async (
  tx: TransactionClient,
  orderId: string,
) => {
  const now = new Date();

  const reservations = await tx.inventoryReservation.findMany({
    where: {
      orderId,
      status: "RESERVED",
    },

    select: {
      id: true,
      packId: true,
      quantity: true,
      expiresAt: true,
    },
  });

  if (reservations.length === 0) {
    return;
  }

  for (const reservation of reservations) {
    // ========================================
    // RESERVATION MUST NOT BE EXPIRED
    // ========================================

    const reservationUpdate =
      await tx.inventoryReservation.updateMany({
        where: {
          id: reservation.id,
          status: "RESERVED",
          expiresAt: {
            gt: now,
          },
        },

        data: {
          status: "CONSUMED",
        },
      });

    if (reservationUpdate.count !== 1) {
      throw new AppError(
        "The inventory reservation is no longer available.",
        409,
      );
    }

    // ========================================
    // CONSUME ACTUAL STOCK
    // ========================================

    const inventoryUpdate =
      await tx.productPack.updateMany({
        where: {
          id: reservation.packId,

          stockQuantity: {
            gte: reservation.quantity,
          },

          reservedQuantity: {
            gte: reservation.quantity,
          },
        },

        data: {
          stockQuantity: {
            decrement: reservation.quantity,
          },

          reservedQuantity: {
            decrement: reservation.quantity,
          },
        },
      });

    if (inventoryUpdate.count !== 1) {
      throw new AppError(
        "Unable to consume inventory for the order.",
        409,
      );
    }
  }
};

// ==========================================
// EXPIRE INVENTORY RESERVATIONS
// ==========================================

export const expireInventoryReservations = async () => {
  return prisma.$transaction(async (tx) => {
    const now = new Date();

    const reservations =
      await tx.inventoryReservation.findMany({
        where: {
          status: "RESERVED",

          expiresAt: {
            lte: now,
          },
        },

        select: {
          id: true,
          packId: true,
          quantity: true,
        },
      });

    let expiredCount = 0;

    for (const reservation of reservations) {
      // ======================================
      // ATOMIC STATE TRANSITION
      // ======================================

      const reservationUpdate =
        await tx.inventoryReservation.updateMany({
          where: {
            id: reservation.id,
            status: "RESERVED",
          },

          data: {
            status: "EXPIRED",
          },
        });

      if (reservationUpdate.count !== 1) {
        continue;
      }

      // ======================================
      // RELEASE RESERVED INVENTORY
      // ======================================

      await tx.productPack.update({
        where: {
          id: reservation.packId,
        },

        data: {
          reservedQuantity: {
            decrement: reservation.quantity,
          },
        },
      });

      expiredCount += 1;
    }

    return {
      expiredCount,
    };
  });
};