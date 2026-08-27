import { Router } from "express";

import {
  shiprocketWebhookController,
} from "../controllers/shipmentWebhookController.js";
import { shipmentWebhookLimiter } from "../middleware/rateLimit.js";

const router = Router();

// ==========================================
// SHIPROCKET WEBHOOK
// ==========================================
//
// POST
// /api/webhooks/shiprocket
//
// ==========================================

router.post(
  "/shiprocket",
  shipmentWebhookLimiter,
  shiprocketWebhookController,
);

export default router;
