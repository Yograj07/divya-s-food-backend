import {
  findActiveProductBySlug,
  findAllActiveProducts,
} from "../repositories/productRepository.js";
import { AppError } from "../utils/AppError.js";

export const getProducts = async () => {
  return findAllActiveProducts();
};

export const getProductBySlug = async (slug: string) => {
  const product = await findActiveProductBySlug(slug);

  if (!product) {
    throw new AppError("Product not found.", 404);
  }

  return product;
};
