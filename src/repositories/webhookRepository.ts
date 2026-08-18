import { prisma } from "../config/database.js";
import { TransactionClient } from "../generated/prisma/internal/prismaNamespace.js";

export const findWebhookEvent = async (provider: string, eventId: string) => {
  return prisma.webhookEvent.findUnique({
    where: {
      provider_eventId: {
        provider,
        eventId,
      },
    },
  });
};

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