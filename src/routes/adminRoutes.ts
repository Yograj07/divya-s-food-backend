import { Router } from "express";

import {
  getAdminDashboardController,
} from "../controllers/adminDashboardController.js";

import {
  getAdminProductsController,
  getAdminProductController,
  createAdminProductController,
  updateAdminProductController,
  createAdminProductPackController,
  updateAdminProductPackController,
  deleteAdminProductPackController,
} from "../controllers/adminProductController.js";

import {
  createProductImageUploadController,
  confirmProductImageUploadController,
  deleteProductImageController,
  updateProductImageController,
  reorderProductImagesController,
} from "../controllers/adminProductImageController.js";

import {
  getAdminInventoryController,
} from "../controllers/adminInventoryController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";
import { validateBody } from "../middleware/validate.js";
import {
  createProductSchema,
  updateProductSchema,
  createProductPackSchema,
  updateProductPackSchema,
} from "../validators/adminProductSchemas.js";
import {
  createProductImageUploadSchema,
  confirmProductImageUploadSchema,
  reorderProductImagesSchema,
  updateProductImageSchema,
} from "../validators/adminProductImageSchemas.js";

const router = Router();

// ==========================================
// ADMIN DASHBOARD
// ==========================================

router.get(
  "/dashboard",
  requireAdmin,
  getAdminDashboardController,
);

// ==========================================
// ADMIN INVENTORY
// ==========================================

router.get(
  "/inventory",
  requireAdmin,
  getAdminInventoryController,
);

// ==========================================
// ADMIN PRODUCTS
// ==========================================

router.get(
  "/products",
  requireAdmin,
  getAdminProductsController,
);

router.post(
  "/products",
  requireAdmin,
  validateBody(createProductSchema),
  createAdminProductController,
);

router.get(
  "/products/:productId",
  requireAdmin,
  getAdminProductController,
);

router.patch(
  "/products/:productId",
  requireAdmin,
  validateBody(updateProductSchema),
  updateAdminProductController,
);

// ==========================================
// ADMIN PRODUCT PACKS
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
// ADMIN PRODUCT IMAGES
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

router.patch(
  "/products/:productId/images/reorder",
  requireAdmin,
  validateBody(reorderProductImagesSchema),
  reorderProductImagesController,
);

router.patch(
  "/products/:productId/images/:imageId",
  requireAdmin,
  validateBody(updateProductImageSchema),
  updateProductImageController,
);

router.delete(
  "/products/:productId/images/:imageId",
  requireAdmin,
  deleteProductImageController,
);

export default router;

