import { Router } from "express";

import { cancelOrderAndRefundController } from "../controllers/adminRefundController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";
import { validateBody } from "../middleware/validate.js";

import { cancelOrderSchema } from "../schemas/adminRefundSchema.js";

const router = Router();

router.post(
  "/orders/:orderId/cancel",
  requireAdmin,
  validateBody(cancelOrderSchema),
  cancelOrderAndRefundController,
);

export default router;
