import { Router } from "express";

import {
  cancelOrderAndRefundController,
  reconcileRefundController,
} from "../controllers/adminRefundController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";

const router = Router();

router.post(
  "/orders/:orderId/cancel",
  requireAdmin,
  cancelOrderAndRefundController,
);

router.post(
  "/refunds/:refundId/reconcile",
  requireAdmin,
  reconcileRefundController,
);

export default router;
