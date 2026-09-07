export type ShipmentWebhookStatus =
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
  | "FAILED"
  | "UNKNOWN";

export interface ShipmentWebhookInput {
  provider: string;

  eventId: string;

  event: string;

  providerShipmentId?: string;

  providerOrderId?: string;

  awbNumber?: string;

  status?: string;

  statusCode?: string;

  rawPayload: unknown;
}

export interface ShipmentWebhookResult {
  processed: boolean;

  alreadyProcessed: boolean;

  duplicateEvent: boolean;

  ignored?: boolean;

  reason?: string;

  shipmentId?: string;

  status?: ShipmentWebhookStatus;
}