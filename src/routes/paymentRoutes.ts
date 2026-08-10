import { Router } from "express";

import {
  createPaymentController,
  verifyPaymentController,
  razorpayWebhookController,
} from "../controllers/paymentController.js";

import { validateBody } from "../middleware/validate.js";

import {
  createPaymentSchema,
  verifyPaymentSchema,
} from "../schemas/paymentSchema.js";

const router = Router();

router.post(
  "/create",
  validateBody(createPaymentSchema),
  createPaymentController,
);

router.post(
  "/verify",
  validateBody(verifyPaymentSchema),
  verifyPaymentController,
);

router.post("/webhook", razorpayWebhookController);

export default router;
