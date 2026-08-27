import type {
  Request,
  Response,
} from "express";

import {
  findAdminOrders,
  findAdminOrderById,
} from "../repositories/adminOrderRepository.js";

import {
  createShipmentForOrder,
  getShipmentCourierOptions,
  assignShipmentCourier,
  generateShipmentLabel,
  scheduleShipmentPickup,
  cancelShipment,
} from "../services/shipmentService.js";

import { AppError } from "../utils/AppError.js";

import { env } from "../config/env.js";

// ==========================================
// GET ADMIN ORDERS
// ==========================================

export const getAdminOrdersController = async (
  req: Request,
  res: Response,
) => {
  const query = req.query as {
    page?: string;
    limit?: string;
    search?: string;
    status?: string;
    paymentStatus?: string;
  };

  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 10);

  if (!Number.isInteger(page) || page < 1) {
    throw new AppError("Invalid page.", 400);
  }

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 50
  ) {
    throw new AppError("Invalid limit.", 400);
  }

  const result = await findAdminOrders({
    page,
    limit,
    search: query.search,
    status: query.status,
    paymentStatus: query.paymentStatus,
  });

  return res.status(200).json({
    success: true,
    data: result,
  });
};

// ==========================================
// GET ADMIN ORDER BY ID
// ==========================================

export const getAdminOrderByIdController = async (
  req: Request,
  res: Response,
) => {
  const orderIdFromParams = req.params.orderId;

  const orderId = Array.isArray(orderIdFromParams)
    ? orderIdFromParams[0]
    : orderIdFromParams;

  if (!orderId) {
    throw new AppError(
      "Order ID is required.",
      400,
    );
  }

  const order = await findAdminOrderById(orderId);

  if (!order) {
    throw new AppError(
      "Order not found.",
      404,
    );
  }

  return res.status(200).json({
    success: true,
    data: order,
  });
};

// ==========================================
// CREATE SHIPMENT
// ==========================================

export const createAdminShipmentController =
  async (
    req: Request,
    res: Response,
  ) => {
    const orderIdFromParams =
      req.params.orderId;

    const orderId = Array.isArray(
      orderIdFromParams,
    )
      ? orderIdFromParams[0]
      : orderIdFromParams;

    if (!orderId) {
      throw new AppError(
        "Order ID is required.",
        400,
      );
    }

    const shipment =
      await createShipmentForOrder(orderId);

    return res.status(201).json({
      success: true,
      message:
        env.shiprocketEnvironment === "PRODUCTION"
          ? "Shipment created successfully in production mode."
          : "Shipment created successfully.",
      data: shipment,
    });
  };

// ==========================================
// GET COURIER OPTIONS
// ==========================================

export const getAdminShipmentCourierOptionsController =
  async (
    req: Request,
    res: Response,
  ) => {
    const orderIdFromParams =
      req.params.orderId;

    const orderId = Array.isArray(
      orderIdFromParams,
    )
      ? orderIdFromParams[0]
      : orderIdFromParams;

    if (!orderId) {
      throw new AppError(
        "Order ID is required.",
        400,
      );
    }

    const couriers =
      await getShipmentCourierOptions(
        orderId,
      );

    return res.status(200).json({
      success: true,
      data: {
        couriers,
      },
    });
  };

// ==========================================
// ASSIGN COURIER + GENERATE AWB
// ==========================================

export const assignAdminShipmentCourierController =
  async (
    req: Request,
    res: Response,
  ) => {
    const orderIdFromParams =
      req.params.orderId;

    const orderId = Array.isArray(
      orderIdFromParams,
    )
      ? orderIdFromParams[0]
      : orderIdFromParams;

    if (!orderId) {
      throw new AppError(
        "Order ID is required.",
        400,
      );
    }

    const courierId =
      req.body?.courierId;

    if (
      typeof courierId !== "string" ||
      !courierId.trim()
    ) {
      throw new AppError(
        "Courier ID is required.",
        400,
      );
    }

    const shipment =
      await assignShipmentCourier(
        orderId,
        courierId,
      );

    return res.status(200).json({
      success: true,
      message:
        "Courier assigned and AWB generated successfully.",
      data: shipment,
    });
  };

// ==========================================
// GENERATE SHIPMENT LABEL
// ==========================================

export const generateAdminShipmentLabelController =
  async (
    req: Request,
    res: Response,
  ) => {
    const orderIdFromParams =
      req.params.orderId;

    const orderId = Array.isArray(
      orderIdFromParams,
    )
      ? orderIdFromParams[0]
      : orderIdFromParams;

    if (!orderId) {
      throw new AppError(
        "Order ID is required.",
        400,
      );
    }

    const shipment =
      await generateShipmentLabel(
        orderId,
      );

    return res.status(200).json({
      success: true,
      message:
        "Shipment label generated successfully.",
      data: shipment,
    });
  };

// ==========================================
// SCHEDULE SHIPMENT PICKUP
// ==========================================

export const scheduleAdminShipmentPickupController =
  async (
    req: Request,
    res: Response,
  ) => {
    const orderIdFromParams =
      req.params.orderId;

    const orderId = Array.isArray(
      orderIdFromParams,
    )
      ? orderIdFromParams[0]
      : orderIdFromParams;

    if (!orderId) {
      throw new AppError(
        "Order ID is required.",
        400,
      );
    }

    const pickupDate =
      req.body?.pickupDate;

    if (
      pickupDate !== undefined &&
      typeof pickupDate !== "string"
    ) {
      throw new AppError(
        "Pickup date must be a string.",
        400,
      );
    }

    const shipment =
      await scheduleShipmentPickup(
        orderId,
        pickupDate,
      );

    return res.status(200).json({
      success: true,
      message:
        "Shipment pickup scheduled successfully.",
      data: shipment,
    });
  };

export const cancelAdminShipmentController = async (
  req: Request,
  res: Response,
) => {
  const orderId = Array.isArray(req.params.orderId)
    ? req.params.orderId[0]
    : req.params.orderId;

  if (!orderId) {
    throw new AppError("Order ID is required.", 400);
  }

  const reason = req.body?.reason;

  if (reason !== undefined && typeof reason !== "string") {
    throw new AppError("Cancellation reason must be a string.", 400);
  }

  const shipment = await cancelShipment(orderId, reason);

  return res.status(200).json({
    success: true,
    message: "Shipment cancelled successfully.",
    data: shipment,
  });
};
