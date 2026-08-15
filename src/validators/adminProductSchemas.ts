import { z } from "zod";

// ==========================================
// PRODUCT
// ==========================================

export const updateProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Product name is required.")
      .max(150, "Product name is too long.")
      .optional(),

    slug: z
      .string()
      .trim()
      .min(1, "Product slug is required.")
      .max(180, "Product slug is too long.")
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug must contain only lowercase letters, numbers, and hyphens.",
      )
      .optional(),

    description: z
      .string()
      .trim()
      .max(2000, "Description is too long.")
      .nullable()
      .optional(),

    brand: z
      .string()
      .trim()
      .max(100, "Brand name is too long.")
      .nullable()
      .optional(),

    flavor: z
      .string()
      .trim()
      .max(100, "Flavor is too long.")
      .nullable()
      .optional(),

    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one product field is required.",
  });

// ==========================================
// PRODUCT PACK FIELDS
// ==========================================

const productPackFields = {
  name: z
    .string()
    .trim()
    .min(1, "Pack name is required.")
    .max(50, "Pack name is too long."),

  weight: z
    .string()
    .trim()
    .min(1, "Pack weight is required.")
    .max(50, "Pack weight is too long."),

  price: z.number().finite().positive("Pack price must be greater than zero."),

  originalPrice: z
    .number()
    .finite()
    .positive("Original price must be greater than zero."),

  badge: z.string().trim().max(50, "Badge is too long.").nullable().optional(),

  isActive: z.boolean().optional(),
};

// ==========================================
// CREATE PACK
// ==========================================

export const createProductPackSchema = z
  .object(productPackFields)
  .refine((value) => value.originalPrice >= value.price, {
    message:
      "Original price must be greater than or equal to the selling price.",
    path: ["originalPrice"],
  });

// ==========================================
// UPDATE PACK
// ==========================================

export const updateProductPackSchema = z
  .object(productPackFields)
  .partial()
  .refine(
    (value) => {
      if (value.price === undefined || value.originalPrice === undefined) {
        return true;
      }

      return value.originalPrice >= value.price;
    },
    {
      message:
        "Original price must be greater than or equal to the selling price.",
      path: ["originalPrice"],
    },
  )
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one pack field is required.",
  });

// ==========================================
// PARAMS
// ==========================================

export const productIdParamSchema = z.object({
  productId: z.coerce.number().int().positive(),
});

export const productPackParamsSchema = z.object({
  productId: z.coerce.number().int().positive(),

  packId: z.coerce.number().int().positive(),
});
