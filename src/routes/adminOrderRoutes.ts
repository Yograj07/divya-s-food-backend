import { Router } from "express";

import { getAdminOrdersController } from "../controllers/adminOrderController.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { validateQuery } from "../middleware/validate.js";
import { adminOrdersQuerySchema } from "../schemas/adminOrderSchema.js";

const router = Router();

router.get(
  "/",
  requireAdmin,
  validateQuery(adminOrdersQuerySchema),
  getAdminOrdersController,
);

export default router;
