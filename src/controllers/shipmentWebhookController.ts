import type {
  Request,
  Response,
} from "express";

import crypto from "node:crypto";

import {
  normalizeShiprocketWebhook,
  type ShiprocketWebhookPayload,
} from "../services/logistics/shiprocketWebhook.js";

import {
  processShipmentWebhook,
} from "../services/shipmentWebhookService.js";

import { env } from "../config/env.js";

import { AppError } from "../utils/AppError.js";

// ==========================================
// SHIPROCKET WEBHOOK
// ==========================================
//
// Shiprocket
//     ↓
// POST /api/webhooks/tracking (or /api/webhooks/shiprocket)
//     ↓
// Validate webhook secret (x-api-key or x-shiprocket-webhook-secret)
//     ↓
// Validate payload
//     ↓
// Normalize payload
//     ↓
// Process shipment webhook
//     ↓
// Update shipment/order/inventory
//
// ==========================================

// ==========================================
// WEBHOOK SECRET VALIDATION
// ==========================================

const validateWebhookSecret = (
  req: Request,
): void => {
  const configuredSecret =
    env.shiprocketWebhookSecret?.trim();

  if (!configuredSecret) {
    if (env.nodeEnv === "production") {
      throw new AppError(
        "Shiprocket webhook authentication is not configured.",
        503,
      );
    }

    return;
  }

  const providedSecretHeader =
    req.headers["x-api-key"] ??
    req.headers["x-shiprocket-webhook-secret"];

  const providedSecret =
    Array.isArray(
      providedSecretHeader,
    )
      ? providedSecretHeader[0]
      : providedSecretHeader;

  if (
    typeof providedSecret !== "string" ||
    !providedSecret.trim()
  ) {
    throw new AppError(
      "Unauthorized Shiprocket webhook.",
      401,
    );
  }

  const supplied = Buffer.from(providedSecret.trim());
  const expected = Buffer.from(configuredSecret);

  if (
    supplied.length !== expected.length ||
    !crypto.timingSafeEqual(supplied, expected)
  ) {
    throw new AppError(
      "Unauthorized Shiprocket webhook.",
      401,
    );
  }
};

// ==========================================
// CONTROLLER
// ==========================================

export const shiprocketWebhookController =
  async (
    req: Request,
    res: Response,
  ) => {
    // ========================================
    // 1. VALIDATE WEBHOOK SECRET
    // ========================================

    validateWebhookSecret(req);

    // ========================================
    // 2. READ PAYLOAD
    // ========================================

    const payload =
      req.body as ShiprocketWebhookPayload;

    // ========================================
    // 3. VALIDATE PAYLOAD
    // ========================================

    if (
      !payload ||
      typeof payload !== "object" ||
      Array.isArray(payload)
    ) {
      throw new AppError(
        "Invalid Shiprocket webhook payload.",
        400,
      );
    }

    if (
      !payload.awb?.trim() &&
      payload.sr_order_id === undefined &&
      !payload.order_id
    ) {
      throw new AppError(
        "Shiprocket webhook identifiers are required.",
        400,
      );
    }

    if (
      !payload.current_status &&
      !payload.shipment_status
    ) {
      throw new AppError(
        "Shiprocket webhook status is required.",
        400,
      );
    }

    // ========================================
    // 4. NORMALIZE SHIPROCKET PAYLOAD
    // ========================================

    const webhookInput =
      normalizeShiprocketWebhook(
        payload,
      );

    if (
      env.nodeEnv === "production" &&
      webhookInput.providerShipmentId &&
      !/^\d+$/.test(webhookInput.providerShipmentId)
    ) {
      throw new AppError(
        "Invalid Shiprocket webhook shipment ID.",
        400,
      );
    }

    // ========================================
    // 5. PROCESS WEBHOOK
    // ========================================

    const result =
      await processShipmentWebhook(
        webhookInput,
      );

    // ========================================
    // 6. RESPONSE
    // ========================================

    return res.status(200).json({
      success: true,
      data: result,
    });
  };
