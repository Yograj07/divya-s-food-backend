import { z } from "zod";

// ==========================================
// PRODUCT
// ==========================================

// ==========================================
// CREATE PRODUCT
// ==========================================

export const createProductSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Product name is required.")
    .max(150, "Product name is too long."),

  slug: z
    .string()
    .trim()
    .min(1, "Product slug is required.")
    .max(180, "Product slug is too long.")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must contain only lowercase letters, numbers, and hyphens.",
    ),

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

  codCharge: z
    .number()
    .finite()
    .min(0, "COD charge cannot be negative.")
    .default(0),

  weight: z.number().finite().positive("Weight must be greater than zero.").nullable().optional(),
  length: z.number().finite().positive("Length must be greater than zero.").nullable().optional(),
  breadth: z.number().finite().positive("Breadth must be greater than zero.").nullable().optional(),
  height: z.number().finite().positive("Height must be greater than zero.").nullable().optional(),

  isActive: z.boolean().default(true),
});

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

    codCharge: z
      .number()
      .finite()
      .min(0, "COD charge cannot be negative.")
      .optional(),

    weight: z.number().finite().positive("Weight must be greater than zero.").nullable().optional(),
    length: z.number().finite().positive("Length must be greater than zero.").nullable().optional(),
    breadth: z.number().finite().positive("Breadth must be greater than zero.").nullable().optional(),
    height: z.number().finite().positive("Height must be greater than zero.").nullable().optional(),

    rating: z
      .number()
      .finite()
      .min(0, "Rating cannot be less than 0.")
      .max(5, "Rating cannot be greater than 5.")
      .nullable()
      .optional(),

    reviewCount: z
      .number()
      .int()
      .min(0, "Review count cannot be negative.")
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

  stockQuantity: z.number().int().min(0, "Stock quantity cannot be negative."),

  lowStockThreshold: z
    .number()
    .int()
    .min(0, "Low-stock threshold cannot be negative."),

  isActive: z.boolean().optional(),
};

// ==========================================
// CREATE PACK
// ==========================================

export const createProductPackSchema = z
  .object({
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

    price: z
      .number()
      .finite()
      .positive("Pack price must be greater than zero."),

    originalPrice: z
      .number()
      .finite()
      .positive("Original price must be greater than zero."),

    badge: z
      .string()
      .trim()
      .max(50, "Badge is too long.")
      .nullable()
      .optional(),

    stockQuantity: z
      .number()
      .int()
      .min(0, "Stock quantity cannot be negative.")
      .default(0),

    lowStockThreshold: z
      .number()
      .int()
      .min(0, "Low-stock threshold cannot be negative.")
      .default(5),

    isActive: z.boolean().optional(),
  })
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
