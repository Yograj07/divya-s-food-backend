import { prisma } from "../config/database.js";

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
