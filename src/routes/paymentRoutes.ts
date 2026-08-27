import { Router } from "express";

import {
  createPaymentController,
  verifyPaymentController,
  createRefundController,
  razorpayWebhookController,
} from "../controllers/paymentController.js";

import { paymentLimiter } from "../middleware/rateLimit.js";

import { validateBody } from "../middleware/validate.js";

import {
  createPaymentSchema,
  verifyPaymentSchema,
  createRefundSchema,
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
// CREATE RAZORPAY REFUND
// ==========================================

router.post(
  "/refund",
  paymentLimiter,
  validateBody(createRefundSchema),
  createRefundController,
);

// ==========================================
// RAZORPAY WEBHOOK
// ==========================================

router.post(
  "/webhook",
  razorpayWebhookController,
);

export default router;