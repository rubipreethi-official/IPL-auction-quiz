import { z } from "zod";

export const adminLoginSchema = z.strictObject({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
