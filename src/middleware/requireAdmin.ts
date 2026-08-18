import type { NextFunction, Request, Response } from "express";
import { getAuth } from "@clerk/express";

import { AppError } from "../utils/AppError.js";

export const requireAdmin = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const { userId, sessionClaims } = getAuth(req);

    // ==========================================
    // AUTHENTICATION
    // ==========================================

    if (!userId) {
      throw new AppError("Admin authentication required.", 401);
    }

    // ==========================================
    // AUTHORIZATION
    // ==========================================

    if (sessionClaims?.metadata?.role !== "admin") {
      throw new AppError(
        "You are not authorized to access the admin area.",
        403,
      );
    }

    next();
  } catch (error) {
    next(error);
  }
};
