import type { NextFunction, Request, Response } from "express";

import { getAdminInventory } from "../services/adminInventoryService.js";

// ==========================================
// GET ADMIN INVENTORY
// ==========================================

export const getAdminInventoryController = async (
  _req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const inventory = await getAdminInventory();

    res.status(200).json({
      success: true,
      data: inventory,
    });
  } catch (error) {
    next(error);
  }
};
