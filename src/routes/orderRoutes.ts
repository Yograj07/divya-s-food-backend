import { Router } from "express";

import {
  createOrderController,
  getOrderConfirmationController,
  trackOrderController,
} from "../controllers/orderController.js";

import { validateBody } from "../middleware/validate.js";

import { createOrderSchema, trackOrderSchema } from "../schemas/orderSchema.js";

const router = Router();

router.post("/", validateBody(createOrderSchema), createOrderController);

router.post("/track", validateBody(trackOrderSchema), trackOrderController);

router.get("/:orderId/confirmation", getOrderConfirmationController);

export default router;
