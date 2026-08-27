import {
  findShipmentByProviderShipmentId,
  findShipmentByProviderOrderId,
  findShipmentByAwb,
  updateShipmentWithStatusHistoryTx,
} from "../repositories/shipmentRepository.js";

import {
  findWebhookEvent,
} from "../repositories/webhookRepository.js";

import {
  updateOrderStatusWithHistory,
} from "../repositories/orderRepository.js";

import {
  consumeOrderInventoryTx,
  releaseOrderInventoryTx,
} from "../repositories/inventoryRepository.js";

import {
  mapShipmentStatus,
} from "./logistics/shipmentStatusMapper.js";

import { prisma } from "../config/database.js";

import { env } from "../config/env.js";

import { AppError } from "../utils/AppError.js";

import type {
  ShipmentWebhookInput,
  ShipmentWebhookResult,
} from "../types/shipmentWebhook.js";

const SHIPROCKET_PROVIDER = "SHIPROCKET";

// ==========================================
// SHIPMENT → ORDER STATUS MAPPING
// ==========================================

const mapShipmentStatusToOrderStatus = (
  status:
    | "CREATED"
    | "COURIER_ASSIGNED"
    | "AWB_GENERATED"
    | "PICKUP_SCHEDULED"
    | "PICKED_UP"
    | "IN_TRANSIT"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "NDR"
    | "RTO"
    | "RTO_DELIVERED"
    | "CANCELLED"
    | "FAILED",
) => {
  switch (status) {
    case "CREATED":
      return "ORDER_RECEIVED" as const;

    case "COURIER_ASSIGNED":
      return "ORDER_RECEIVED" as const;

    case "AWB_GENERATED":
      return "PACKED" as const;

    case "PICKUP_SCHEDULED":
      return "PACKED" as const;

    case "PICKED_UP":
      return "SHIPPED" as const;

    case "IN_TRANSIT":
      return "IN_TRANSIT" as const;

    case "OUT_FOR_DELIVERY":
      return "OUT_FOR_DELIVERY" as const;

    case "DELIVERED":
      return "DELIVERED" as const;

    case "NDR":
      return "NDR" as const;

    case "RTO":
      return "RTO" as const;

    case "RTO_DELIVERED":
      return "RTO" as const;

    case "CANCELLED":
      return "CANCELLED" as const;

    case "FAILED":
      return null;

    default:
      return null;
  }
};

const allowedStatusTransitions: Record<
  string,
  string[]
> = {
  NOT_CREATED: ["CREATED"],
  CREATED: ["COURIER_ASSIGNED", "AWB_GENERATED", "CANCELLED"],
  COURIER_ASSIGNED: ["AWB_GENERATED", "CANCELLED"],
  AWB_GENERATED: ["PICKUP_SCHEDULED", "CANCELLED"],
  PICKUP_SCHEDULED: ["PICKED_UP", "CANCELLED"],
  PICKED_UP: ["IN_TRANSIT", "RTO"],
  IN_TRANSIT: ["OUT_FOR_DELIVERY", "RTO"],
  OUT_FOR_DELIVERY: ["DELIVERED", "RTO"],
  RTO: ["RTO_DELIVERED"],
};

// ==========================================
// PROCESS SHIPMENT WEBHOOK
// ==========================================

export const processShipmentWebhook =
  async (
    input: ShipmentWebhookInput,
  ): Promise<ShipmentWebhookResult> => {
    // ========================================
    // 1. VALIDATE EVENT ID
    // ========================================

    if (!input.eventId.trim()) {
      throw new AppError(
        "Shipment webhook event ID is required.",
        400,
      );
    }

    // ========================================
    // 2. IDEMPOTENCY CHECK
    // ========================================

    const existingEvent =
      await findWebhookEvent(
        input.provider,
        input.eventId,
      );

    if (existingEvent) {
      return {
        processed: true,
        alreadyProcessed: true,
        duplicateEvent: true,
      };
    }

    // ========================================
    // 3. MAP PROVIDER STATUS
    // ========================================

    const mappedStatus =
      mapShipmentStatus(
        input.status,
      );

    // ========================================
    // 4. UNKNOWN STATUS
    // ========================================

    if (mappedStatus === "UNKNOWN") {
      await prisma.webhookEvent.create({
        data: {
          provider:
            input.provider,

          eventId:
            input.eventId,

          event:
            input.event,
        },
      });

      return {
        processed: false,
        alreadyProcessed: false,
        duplicateEvent: false,
        ignored: true,
        reason:
          "Unsupported shipment status.",
      };
    }

    // ========================================
    // 5. FIND LOCAL SHIPMENT
    // ========================================

    let shipment = null;

    if (
      input.providerShipmentId
    ) {
      shipment =
        await findShipmentByProviderShipmentId(
          SHIPROCKET_PROVIDER,
          input.providerShipmentId,
        );
    }

    if (
      !shipment &&
      input.providerOrderId
    ) {
      shipment =
        await findShipmentByProviderOrderId(
          SHIPROCKET_PROVIDER,
          input.providerOrderId,
        );
    }

    if (
      !shipment &&
      input.awbNumber
    ) {
      shipment =
        await findShipmentByAwb(
          SHIPROCKET_PROVIDER,
          input.awbNumber,
        );
    }

    // ========================================
    // 6. SHIPMENT NOT FOUND
    // ========================================

    if (!shipment) {
      await prisma.webhookEvent.create({
        data: {
          provider:
            input.provider,

          eventId:
            input.eventId,

          event:
            input.event,
        },
      });

      return {
        processed: false,
        alreadyProcessed: false,
        duplicateEvent: false,
        ignored: true,
        reason:
          "Shipment was not found in the local database.",
      };
    }

    if (
      env.nodeEnv === "production" &&
      shipment.environment !== "PRODUCTION"
    ) {
      throw new AppError(
        "A Shiprocket test shipment cannot be updated by the production webhook.",
        409,
      );
    }

    // ========================================
    // 7. SAME STATUS
    // ========================================
    //
    // We still record the webhook event.
    //
    // No duplicate shipment/order history
    // or inventory operation is performed.
    // ========================================

    if (
      shipment.status ===
      mappedStatus
    ) {
      await prisma.webhookEvent.create({
        data: {
          provider:
            input.provider,

          eventId:
            input.eventId,

          event:
            input.event,
        },
      });

      return {
        processed: true,
        alreadyProcessed: false,
        duplicateEvent: false,
        shipmentId:
          shipment.id,
        status:
          mappedStatus,
      };
    }

    if (
      !allowedStatusTransitions[
        shipment.status
      ]?.includes(mappedStatus)
    ) {
      throw new AppError(
        `Shipment cannot transition from ${shipment.status} to ${mappedStatus}.`,
        409,
      );
    }

    // ========================================
    // 8. MAP SHIPMENT → ORDER STATUS
    // ========================================

    const orderStatus =
      mapShipmentStatusToOrderStatus(
        mappedStatus,
      );

    // ========================================
    // 9. BUILD SHIPMENT DATA
    // ========================================

    const webhookTimestamp =
      new Date();

    const shipmentData = {
      providerShipmentId:
        input.providerShipmentId,

      providerOrderId:
        input.providerOrderId,

      awbNumber:
        input.awbNumber,

      ...(mappedStatus ===
      "PICKED_UP"
        ? {
            pickedUpAt:
              webhookTimestamp,
          }
        : {}),

      ...(mappedStatus ===
      "DELIVERED"
        ? {
            deliveredAt:
              webhookTimestamp,
          }
        : {}),


      ...(mappedStatus ===
      "CANCELLED"
        ? {
            cancelledAt:
              webhookTimestamp,
          }
        : {}),
    };

    // ========================================
    // 10. ATOMIC UPDATE
    // ========================================
    //
    // Shipment
    // Shipment history
    // Order
    // Order history
    // Payment
    // Inventory
    // Webhook event
    //
    // All operations succeed or fail together.
    // ========================================

    const updatedShipment =
      await prisma.$transaction(
        async (tx) => {
          // --------------------------------------
          // UPDATE SHIPMENT
          // --------------------------------------

          const shipmentResult =
            await updateShipmentWithStatusHistoryTx(
              tx,
              {
                shipmentId:
                  shipment.id,

                status:
                  mappedStatus,

                providerStatus:
                  input.statusCode ??
                  input.status ??
                  input.event,

                note:
                  `Shipment status updated from ${input.provider}.`,

                shipmentData,
              },
            );

          // --------------------------------------
          // UPDATE ORDER
          // --------------------------------------

          if (orderStatus) {
            await updateOrderStatusWithHistory(
              tx,
              {
                orderId:
                  shipment.orderId,

                status:
                  orderStatus,

                note:
                  `Order status updated automatically from shipment status ${mappedStatus}.`,
              },
            );
          }

          // --------------------------------------
          // DELIVERED
          // --------------------------------------
          //
          // Delivery means:
          //
          // 1. COD payment becomes PAID
          // 2. Order paymentStatus becomes PAID
          // 3. Reserved inventory becomes CONSUMED
          //
          // --------------------------------------

          if (
            mappedStatus ===
            "DELIVERED"
          ) {
            const payment =
              await tx.payment.findUnique({
                where: {
                  orderId:
                    shipment.orderId,
                },
              });

            // ------------------------------------
            // COD PAYMENT
            // ------------------------------------

            if (
              payment &&
              payment.method === "COD" &&
              payment.status === "PENDING"
            ) {
              await tx.payment.update({
                where: {
                  id:
                    payment.id,
                },

                data: {
                  status:
                    "PAID",

                  paidAt:
                    webhookTimestamp,
                },
              });

              // ----------------------------------
              // SYNC ORDER PAYMENT STATUS
              // ----------------------------------

              await tx.order.update({
                where: {
                  id:
                    shipment.orderId,
                },

                data: {
                  paymentStatus:
                    "PAID",
                },
              });
            }

            // ------------------------------------
            // CONSUME INVENTORY
            // ------------------------------------

            await consumeOrderInventoryTx(
              tx,
              shipment.orderId,
            );
          }

          // --------------------------------------
          // RTO / CANCELLED
          // --------------------------------------
          //
          // Shipment did not reach customer.
          //
          // Reserved inventory must be released.
          //
          // Stock quantity remains unchanged.
          // --------------------------------------

          if (
            mappedStatus === "RTO" ||
            mappedStatus === "CANCELLED"
          ) {
            await releaseOrderInventoryTx(
              tx,
              shipment.orderId,
            );
          }

          // --------------------------------------
          // RECORD WEBHOOK EVENT
          // --------------------------------------

          await tx.webhookEvent.create({
            data: {
              provider:
                input.provider,

              eventId:
                input.eventId,

              event:
                input.event,
            },
          });

          return shipmentResult;
        },
      );

    // ========================================
    // 11. RETURN RESULT
    // ========================================

    return {
      processed: true,

      alreadyProcessed: false,

      duplicateEvent: false,

      shipmentId:
        updatedShipment.id,

      status:
        mappedStatus,
    };
  };
