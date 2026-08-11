import { Router } from "express";

import {
  getAdminOrderByIdController,
  getAdminOrdersController,
  updateAdminOrderStatusController,
} from "../controllers/adminOrderController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";

import { validateBody, validateQuery } from "../middleware/validate.js";

import {
  adminOrdersQuerySchema,
  updateAdminOrderStatusSchema,
} from "../schemas/adminOrderSchema.js";

const router = Router();

router.get(
  "/",
  requireAdmin,
  validateQuery(adminOrdersQuerySchema),
  getAdminOrdersController,
);

router.get("/:orderId", requireAdmin, getAdminOrderByIdController);

router.patch(
  "/:orderId/status",
  requireAdmin,
  validateBody(updateAdminOrderStatusSchema),
  updateAdminOrderStatusController,
);

export default router;
