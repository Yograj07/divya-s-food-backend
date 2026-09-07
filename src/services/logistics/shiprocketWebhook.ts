import crypto from "node:crypto";

import type {
  ShipmentWebhookInput,
} from "../../types/shipmentWebhook.js";

export interface ShiprocketWebhookPayload {
  awb?: string;

  courier_name?: string;

  current_status?: string;

  current_status_id?: number | string;

  shipment_status?: string;

  shipment_status_id?: number | string;

  current_timestamp?: string;

  order_id?: string;

  sr_order_id?: number | string;

  awb_assigned_date?: string;

  pickup_scheduled_date?: string;

  etd?: string;

  scans?: unknown[];

  [key: string]: unknown;
}

// ==========================================
// CREATE EVENT ID
// ==========================================
//
// Shiprocket's documented sample payload does
// not provide a dedicated webhook event ID.
//
// We therefore create a deterministic hash
// from the complete payload.
//
// Same payload
//      ↓
// Same hash
//      ↓
// Duplicate webhook detected
//
// ==========================================

const createWebhookEventId = (
  payload: ShiprocketWebhookPayload,
): string => {
  const serialized = JSON.stringify(payload);

  return crypto
    .createHash("sha256")
    .update(serialized)
    .digest("hex");
};

// ==========================================
// NORMALIZE SHIPROCKET WEBHOOK
// ==========================================

export const normalizeShiprocketWebhook = (
  payload: ShiprocketWebhookPayload,
): ShipmentWebhookInput => {
  const eventId =
    createWebhookEventId(payload);

  const status =
    typeof payload.current_status === "string"
      ? payload.current_status
      : typeof payload.shipment_status === "string"
        ? payload.shipment_status
        : undefined;

  const statusCode =
    payload.shipment_status_id !== undefined
      ? String(payload.shipment_status_id)
      : payload.current_status_id !== undefined
        ? String(payload.current_status_id)
        : undefined;

  const providerShipmentId =
    payload.sr_order_id !== undefined
      ? String(payload.sr_order_id)
      : undefined;

  const providerOrderId =
    typeof payload.order_id === "string"
      ? payload.order_id
      : payload.order_id !== undefined
        ? String(payload.order_id)
        : undefined;

  return {
    provider: "SHIPROCKET",

    eventId,

    event: "shipment.status.updated",

    providerShipmentId,

    providerOrderId,

    awbNumber:
      typeof payload.awb === "string"
        ? payload.awb
        : undefined,

    status,

    statusCode,

    rawPayload: payload,
  };
};