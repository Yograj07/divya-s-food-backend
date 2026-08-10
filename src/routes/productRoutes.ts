import { Router } from "express";

import {
  getProductBySlugController,
  getProductsController,
} from "../controllers/productController.js";

const router = Router();

router.get("/", getProductsController);

router.get("/:slug", getProductBySlugController);

export default router;
