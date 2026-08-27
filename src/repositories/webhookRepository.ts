import { prisma } from "../config/database.js";

import { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";

// ==========================================
// FIND WEBHOOK EVENT
// ==========================================
//
// Used for webhook idempotency.
//
// Same provider + same eventId means the
// webhook has already been processed.
//

export const findWebhookEvent = async (
  provider: string,
  eventId: string,
) => {
  return prisma.webhookEvent.findUnique({
    where: {
      provider_eventId: {
        provider,
        eventId,
      },
    },
  });
};

// ==========================================
// RECORD WEBHOOK EVENT
// ==========================================
//
// Used when the operation is not already
// running inside a Prisma transaction.
//

export const recordWebhookEvent = async (input: {
  provider: string;
  eventId: string;
  event: string;
}) => {
  return prisma.webhookEvent.create({
    data: {
      provider: input.provider,
      eventId: input.eventId,
      event: input.event,
    },
  });
};

// ==========================================
// RECORD WEBHOOK EVENT — TRANSACTION
// ==========================================
//
// Used by shipmentWebhookService when the
// webhook event must be stored together with:
//
// - Shipment update
// - Shipment status history
// - Order update
// - Order status history
//
// All operations then belong to the same
// database transaction.
//

export const recordWebhookEventTx = async (
  tx: TransactionClient,
  data: {
    provider: string;
    eventId: string;
    event: string;
  },
) => {
  return tx.webhookEvent.create({
    data: {
      provider: data.provider,
      eventId: data.eventId,
      event: data.event,
    },
  });
};