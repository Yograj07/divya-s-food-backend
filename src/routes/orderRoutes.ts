import { Router } from "express";

import {
  createOrderController,
  getOrderConfirmationController,
} from "../controllers/orderController.js";
import { validateBody } from "../middleware/validate.js";
import { createOrderSchema } from "../schemas/orderSchema.js";

const router = Router();

router.post("/", validateBody(createOrderSchema), createOrderController);

router.get("/:orderId/confirmation", getOrderConfirmationController);

export default router;
