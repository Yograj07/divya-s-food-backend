import { Router } from "express";

import {
  getAdminOrderByIdController,
  getAdminOrdersController,
  createAdminShipmentController,
  getAdminShipmentCourierOptionsController,
  assignAdminShipmentCourierController,
  generateAdminShipmentLabelController,
  scheduleAdminShipmentPickupController,
  cancelAdminShipmentController,
} from "../controllers/adminOrderController.js";

import { requireAdmin } from "../middleware/requireAdmin.js";

import {
  validateQuery,
} from "../middleware/validate.js";

import {
  adminOrdersQuerySchema,
} from "../schemas/adminOrderSchema.js";

const router = Router();

// ==========================================
// ADMIN ORDERS
// ==========================================

router.get(
  "/",
  requireAdmin,
  validateQuery(adminOrdersQuerySchema),
  getAdminOrdersController,
);

// ==========================================
// ADMIN ORDER DETAILS
// ==========================================

router.get(
  "/:orderId",
  requireAdmin,
  getAdminOrderByIdController,
);

// ==========================================
// CREATE SHIPMENT
// ==========================================

router.post(
  "/:orderId/shipment",
  requireAdmin,
  createAdminShipmentController,
);

// ==========================================
// GET COURIER OPTIONS
// ==========================================

router.get(
  "/:orderId/shipment/couriers",
  requireAdmin,
  getAdminShipmentCourierOptionsController,
);

// ==========================================
// ASSIGN COURIER + GENERATE AWB
// ==========================================

router.post(
  "/:orderId/shipment/courier",
  requireAdmin,
  assignAdminShipmentCourierController,
);

// ==========================================
// GENERATE LABEL
// ==========================================

router.post(
  "/:orderId/shipment/label",
  requireAdmin,
  generateAdminShipmentLabelController,
);

// ==========================================
// SCHEDULE PICKUP
// ==========================================

router.post(
  "/:orderId/shipment/pickup",
  requireAdmin,
  scheduleAdminShipmentPickupController,
);

router.post(
  "/:orderId/shipment/cancel",
  requireAdmin,
  cancelAdminShipmentController,
);

export default router;
