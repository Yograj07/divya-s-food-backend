import { Router } from "express";

import { getAdminDashboardController } from "../controllers/adminDashboardController.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

const router = Router();

router.get("/dashboard", requireAdmin, getAdminDashboardController);

export default router;
