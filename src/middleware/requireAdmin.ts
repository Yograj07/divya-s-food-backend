import type { NextFunction, Request, Response } from "express";
import { getAuth, clerkClient } from "@clerk/express";

import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export const requireAdmin = async (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  try {
    const { userId } = getAuth(req);

    if (!userId) {
      throw new AppError("Admin authentication required.", 401);
    }

    const user = await clerkClient.users.getUser(userId);

    const primaryEmail = user.emailAddresses.find(
      (email) => email.id === user.primaryEmailAddressId,
    );

    if (!primaryEmail) {
      throw new AppError("Admin account has no email address.", 403);
    }

    if (
      primaryEmail.emailAddress.toLowerCase() !== env.adminEmail.toLowerCase()
    ) {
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
