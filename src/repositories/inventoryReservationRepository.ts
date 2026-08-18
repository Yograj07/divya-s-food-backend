import { prisma } from "../config/database.js";
import type { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";

// ==========================================
// EXPIRE INVENTORY RESERVATIONS
// ==========================================
//
// RESERVED
//     ↓
// EXPIRED
//
// The reserved quantity is released back to
// available inventory.
//
// The reservation record is retained for audit
// purposes.
//

export const expireInventoryReservations = async () => {
  return prisma.$transaction(async (tx) => {
    const now = new Date();

    const reservations = await tx.inventoryReservation.findMany({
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
      // ========================================
      // ATOMIC STATE TRANSITION
      // ========================================
      //
      // Payment settlement may be racing with
      // expiration. Only one operation can move
      // the reservation away from RESERVED.
      //

      const reservationUpdate = await tx.inventoryReservation.updateMany({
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

      // ========================================
      // RELEASE RESERVED INVENTORY
      // ========================================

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
