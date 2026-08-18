import { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";
import { AppError } from "../utils/AppError.js";

// ==========================================
// CONSUME INVENTORY RESERVATION
// ==========================================
//
// Called when payment has been successfully
// confirmed.
//
// RESERVED
//    ↓
// CONSUMED
//
// stockQuantity decreases.
// reservedQuantity decreases.
//
// This operation is intentionally idempotent.
// If the reservation is already CONSUMED,
// nothing is deducted again.
//

// ==========================================
// CONSUME ORDER INVENTORY
// ==========================================
//
// RESERVED
//     ↓
// CONSUMED
//
// This operation is idempotent and concurrency-safe.
//
// Only a reservation that is:
//   - RESERVED
//   - not expired
//
// can be consumed.
//
// The reservation state transition and inventory
// quantity update happen inside the same transaction.
//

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
  });

  if (reservations.length === 0) {
    return;
  }

  for (const reservation of reservations) {
    // ========================================
    // ATOMIC RESERVATION STATE TRANSITION
    // ========================================

    const reservationUpdate = await tx.inventoryReservation.updateMany({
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

    // Another transaction may have already:
    //
    // RESERVED → CONSUMED
    //
    // or:
    //
    // RESERVED → EXPIRED
    //
    // In either case, this transaction must not
    // consume inventory.

    if (reservationUpdate.count !== 1) {
      throw new AppError(
        "The inventory reservation is no longer available.",
        409,
      );
    }

    // ========================================
    // CONSUME ACTUAL STOCK
    // ========================================

    const inventoryUpdate = await tx.productPack.updateMany({
      where: {
        id: reservation.packId,

        // Defensive checks.
        //
        // We should never consume more inventory
        // than has actually been reserved or stocked.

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
        "Unable to consume inventory for the paid order.",
        409,
      );
    }
  }
};
