import { z } from "zod";

/** Mirrors the CHECK in public.shop_settings_valid(). */
export const shopSettingsSchema = z.object({
  slot_step: z.union([z.literal(15), z.literal(30)]),
  min_notice_min: z.number().int().min(0).max(10080),
  max_days_ahead: z.number().int().min(1).max(90),
  buffer_min: z.number().int().min(0).max(120),
  cancel_cutoff_min: z.number().int().min(0).max(10080),
  reminder_before_min: z.number().int().min(0).max(2880),
  default_locale: z.enum(["ka", "en"]),
});

export type ShopSettings = z.infer<typeof shopSettingsSchema>;
