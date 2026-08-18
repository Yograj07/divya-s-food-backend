import { Router } from "express";

import {
  createOrderController,
  getOrderConfirmationController,
  trackOrderController,
} from "../controllers/orderController.js";

import {
  orderCreationLimiter,
  orderTrackingLimiter,
} from "../middleware/rateLimit.js";

import { validateBody } from "../middleware/validate.js";

import { createOrderSchema, trackOrderSchema } from "../schemas/orderSchema.js";

const router = Router();

// ==========================================
// CREATE ORDER
// ==========================================

router.post(
  "/",
  orderCreationLimiter,
  validateBody(createOrderSchema),
  createOrderController,
);

// ==========================================
// TRACK ORDER
// ==========================================

router.post(
  "/track",
  orderTrackingLimiter,
  validateBody(trackOrderSchema),
  trackOrderController,
);

// ==========================================
// ORDER CONFIRMATION
// ==========================================

router.get("/:orderId/confirmation", getOrderConfirmationController);

export default router;
