import { z } from "zod";

export const cancelOrderSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(500)
    .optional(),
});