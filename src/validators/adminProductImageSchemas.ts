import { z } from "zod";

// ==========================================
// CREATE UPLOAD
// ==========================================

export const createProductImageUploadSchema = z.object({
  fileName: z
    .string()
    .trim()
    .min(1, "File name is required.")
    .max(255, "File name is too long."),

  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),

  fileSize: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024, "Image size must not exceed 5 MB."),
});

// ==========================================
// CONFIRM UPLOAD
// ==========================================

export const confirmProductImageUploadSchema = z.object({
  path: z.string().trim().min(1).max(500),

  alt: z
    .string()
    .trim()
    .max(255, "Alt text is too long.")
    .nullable()
    .optional(),

  isPrimary: z.boolean().optional(),

  replaceImageId: z.number().int().positive().optional(),
});

// ==========================================
// UPDATE IMAGE
// ==========================================

export const updateProductImageSchema = z
  .object({
    alt: z
      .string()
      .trim()
      .max(255, "Alt text is too long.")
      .nullable()
      .optional(),

    isPrimary: z.boolean().optional(),

    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one image field is required.",
  });

// ==========================================
// REORDER
// ==========================================

export const reorderProductImagesSchema = z.object({
  imageIds: z.array(z.number().int().positive()).min(1).max(20),
});
