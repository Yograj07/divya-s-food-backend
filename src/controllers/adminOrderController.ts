import type { Request, Response } from "express";

import { findAdminOrders } from "../repositories/adminOrderRepository.js";
import { AppError } from "../utils/AppError.js";

export const getAdminOrdersController = async (req: Request, res: Response) => {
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

  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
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
