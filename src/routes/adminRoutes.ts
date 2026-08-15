import { Router } from "express";

import { getAdminDashboardController } from "../controllers/adminDashboardController.js";

import {
  createAdminProductPackController,
  deleteAdminProductPackController,
  getAdminProductController,
  getAdminProductsController,
  updateAdminProductController,
  updateAdminProductPackController,
} from "../controllers/adminProductController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";
import { validateBody } from "../middleware/validate.js";

import {
  createProductPackSchema,
  updateProductPackSchema,
  updateProductSchema,
} from "../validators/adminProductSchemas.js";

const router = Router();

// ==========================================
// DASHBOARD
// ==========================================

router.get("/dashboard", requireAdmin, getAdminDashboardController);

// ==========================================
// PRODUCTS
// ==========================================

router.get("/products", requireAdmin, getAdminProductsController);

router.get("/products/:productId", requireAdmin, getAdminProductController);

router.patch(
  "/products/:productId",
  requireAdmin,
  validateBody(updateProductSchema),
  updateAdminProductController,
);

// ==========================================
// PRODUCT PACKS
// ==========================================

router.post(
  "/products/:productId/packs",
  requireAdmin,
  validateBody(createProductPackSchema),
  createAdminProductPackController,
);

router.patch(
  "/products/:productId/packs/:packId",
  requireAdmin,
  validateBody(updateProductPackSchema),
  updateAdminProductPackController,
);

router.delete(
  "/products/:productId/packs/:packId",
  requireAdmin,
  deleteAdminProductPackController,
);

export default router;
