import { prisma } from "../config/database.js";
import { env } from "../config/env.js";
import { getLogisticsProvider } from "../services/logistics/logisticsProviderFactory.js";
import { mapShipmentStatus } from "../services/logistics/shipmentStatusMapper.js";
import { updateShipmentWithStatusHistoryTx, updateShipment } from "../repositories/shipmentRepository.js";
import { updateOrderStatusWithHistory } from "../repositories/orderRepository.js";
import { consumeOrderInventoryTx, releaseOrderInventoryTx } from "../repositories/inventoryRepository.js";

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
    case "COURIER_ASSIGNED":
      return "ORDER_RECEIVED" as const;
    case "AWB_GENERATED":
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
    case "RTO_DELIVERED":
      return "RTO" as const;
    case "CANCELLED":
      return "CANCELLED" as const;
    default:
      return null;
  }
};

let pollTimer: NodeJS.Timeout | null = null;
let isPolling = false;

export const pollShadowfaxTrackingOnce = async (): Promise<{
  scannedCount: number;
  updatedCount: number;
  errorCount: number;
}> => {
  if (isPolling) {
    return { scannedCount: 0, updatedCount: 0, errorCount: 0 };
  }

  isPolling = true;
  let scannedCount = 0;
  let updatedCount = 0;
  let errorCount = 0;

  try {
    const activeShipments = await prisma.shipment.findMany({
      where: {
        provider: "SHADOWFAX",
        status: {
          notIn: ["DELIVERED", "CANCELLED", "RTO_DELIVERED", "FAILED"],
        },
        awbNumber: {
          not: null,
        },
      },
      include: {
        order: {
          include: {
            payment: true,
          },
        },
      },
    });

    scannedCount = activeShipments.length;

    if (scannedCount === 0) {
      return { scannedCount: 0, updatedCount: 0, errorCount: 0 };
    }

    for (const shipment of activeShipments) {
      if (!shipment.awbNumber) {
        continue;
      }

      try {
        const logisticsEnvironment = shipment.environment === "PRODUCTION" ? "PRODUCTION" : "TEST";
        const provider = getLogisticsProvider("SHADOWFAX", logisticsEnvironment);

        const result = await provider.getTracking({
          awbNumber: shipment.awbNumber,
          providerShipmentId: shipment.providerShipmentId ?? undefined,
          providerOrderId: shipment.providerOrderId ?? undefined,
        });

        if (!result.success) {
          continue;
        }

        const mappedStatus = mapShipmentStatus(result.currentStatus);

        if (mappedStatus === "UNKNOWN") {
          continue;
        }

        const statusChanged = mappedStatus !== shipment.status;
        const trackingUrlChanged = Boolean(result.trackingUrl && result.trackingUrl !== shipment.trackingUrl);

        if (!statusChanged && !trackingUrlChanged) {
          continue;
        }

        const orderStatus = mapShipmentStatusToOrderStatus(mappedStatus);
        const webhookTimestamp = new Date();

        await prisma.$transaction(async (tx) => {
          if (statusChanged) {
            await updateShipmentWithStatusHistoryTx(tx, {
              shipmentId: shipment.id,
              status: mappedStatus,
              providerStatus: result.providerStatus ?? mappedStatus,
              note: `Shadowfax background poller updated status to ${mappedStatus}.`,
              shipmentData: {
                trackingUrl: result.trackingUrl ?? shipment.trackingUrl,
                ...(mappedStatus === "PICKED_UP" ? { pickedUpAt: webhookTimestamp } : {}),
                ...(mappedStatus === "DELIVERED" ? { deliveredAt: webhookTimestamp } : {}),
                ...(mappedStatus === "CANCELLED" ? { cancelledAt: webhookTimestamp } : {}),
              },
            });

            if (orderStatus) {
              await updateOrderStatusWithHistory(tx, {
                orderId: shipment.orderId,
                status: orderStatus,
                note: `Order status updated automatically from Shadowfax shipment status ${mappedStatus}.`,
              });
            }

            if (mappedStatus === "DELIVERED") {
              const payment = shipment.order.payment;
              if (payment && payment.method === "COD" && payment.status === "PENDING") {
                await tx.payment.update({
                  where: { id: payment.id },
                  data: {
                    status: "PAID",
                    paidAt: webhookTimestamp,
                  },
                });
                await tx.order.update({
                  where: { id: shipment.orderId },
                  data: { paymentStatus: "PAID" },
                });
              }
              await consumeOrderInventoryTx(tx, shipment.orderId);
            }

            if (mappedStatus === "RTO" || mappedStatus === "CANCELLED") {
              await releaseOrderInventoryTx(tx, shipment.orderId);
            }
          } else if (trackingUrlChanged && result.trackingUrl) {
            await updateShipment(shipment.id, {
              trackingUrl: result.trackingUrl,
            });
          }
        });

        updatedCount += 1;
        console.log(
          `[Shadowfax Poller] Successfully updated shipment ${shipment.id} (AWB: ${shipment.awbNumber}) to ${mappedStatus}.`,
        );
      } catch (shipmentError) {
        errorCount += 1;
        console.error(
          `[Shadowfax Poller] Error polling shipment ${shipment.id} (AWB: ${shipment.awbNumber}):`,
          shipmentError instanceof Error ? shipmentError.message : shipmentError,
        );
      }

      // Small delay between API calls to prevent rate limit bursting
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  } catch (error) {
    console.error("[Shadowfax Poller] Failed polling active shipments cycle:", error);
  } finally {
    isPolling = false;
  }

  return { scannedCount, updatedCount, errorCount };
};

export const startShadowfaxTrackingPoller = () => {
  if (pollTimer) {
    return;
  }

  const pollIntervalMs = env.shadowfaxTrackingPollIntervalMinutes * 60 * 1000;

  console.log(
    `[Shadowfax Poller] Starting background status poller (interval: ${env.shadowfaxTrackingPollIntervalMinutes} minute(s)).`,
  );

  // Run once on server startup
  void pollShadowfaxTrackingOnce();

  pollTimer = setInterval(() => {
    void pollShadowfaxTrackingOnce();
  }, pollIntervalMs);
};

export const stopShadowfaxTrackingPoller = () => {
  if (!pollTimer) {
    return;
  }

  clearInterval(pollTimer);
  pollTimer = null;
  console.log("[Shadowfax Poller] Stopped background status poller.");
};
