import { Router } from "express";

import { getAdminDashboardController } from "../controllers/adminDashboardController.js";

import {
  createAdminProductController,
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
  createProductSchema,
  updateProductPackSchema,
  updateProductSchema,
} from "../validators/adminProductSchemas.js";

import {
  confirmProductImageUploadController,
  createProductImageUploadController,
  deleteProductImageController,
  reorderProductImagesController,
  updateProductImageController,
} from "../controllers/adminProductImageController.js";

import {
  confirmProductImageUploadSchema,
  createProductImageUploadSchema,
  reorderProductImagesSchema,
  updateProductImageSchema,
} from "../validators/adminProductImageSchemas.js";

import { getAdminInventoryController } from "../controllers/adminInventoryController.js";

const router = Router();

// ==========================================
// DASHBOARD
// ==========================================

router.get("/dashboard", requireAdmin, getAdminDashboardController);

// ==========================================
// INVENTORY
// ==========================================

router.get("/inventory", requireAdmin, getAdminInventoryController);

// ==========================================
// PRODUCTS
// ==========================================

router.get("/products", requireAdmin, getAdminProductsController);

router.post(
  "/products",
  requireAdmin,
  validateBody(createProductSchema),
  createAdminProductController,
);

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

// ==========================================
// PRODUCT IMAGES
// ==========================================

router.post(
  "/products/:productId/images/upload",
  requireAdmin,
  validateBody(createProductImageUploadSchema),
  createProductImageUploadController,
);

router.post(
  "/products/:productId/images/confirm",
  requireAdmin,
  validateBody(confirmProductImageUploadSchema),
  confirmProductImageUploadController,
);

router.delete(
  "/products/:productId/images/:imageId",
  requireAdmin,
  deleteProductImageController,
);

router.patch(
  "/products/:productId/images/:imageId",
  requireAdmin,
  validateBody(updateProductImageSchema),
  updateProductImageController,
);

router.patch(
  "/products/:productId/images/reorder",
  requireAdmin,
  validateBody(reorderProductImagesSchema),
  reorderProductImagesController,
);

export default router;
