import { Router } from "express";

import {
  createPaymentController,
  verifyPaymentController,
  razorpayWebhookController,
} from "../controllers/paymentController.js";

import { paymentLimiter } from "../middleware/rateLimit.js";

import { validateBody } from "../middleware/validate.js";

import {
  createPaymentSchema,
  verifyPaymentSchema,
} from "../schemas/paymentSchema.js";

const router = Router();

// ==========================================
// CREATE RAZORPAY ORDER
// ==========================================

router.post(
  "/create",
  paymentLimiter,
  validateBody(createPaymentSchema),
  createPaymentController,
);

// ==========================================
// VERIFY RAZORPAY PAYMENT
// ==========================================

router.post(
  "/verify",
  paymentLimiter,
  validateBody(verifyPaymentSchema),
  verifyPaymentController,
);

// ==========================================
// RAZORPAY WEBHOOK
// ==========================================

router.post(
  "/webhook",
  razorpayWebhookController,
);

export default router;