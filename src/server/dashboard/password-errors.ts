import type { ChangePasswordError } from "@/lib/pilot-contract";

/**
 * GoTrue updateUser error → changePassword error (pure). With
 * auth.email.require_current_password on (supabase/config.jsonc; production:
 * dashboard setting), GoTrue answers 400 current_password_invalid for a wrong
 * current password and current_password_required when it is missing (never
 * sent by us, but mapped the same). Verified against GoTrue v2.199.0.
 * null → unexpected (the caller throws).
 */
export function changePasswordErrorFor(error: {
  code?: string | null;
  status?: number | null;
}): ChangePasswordError | null {
  switch (error.code) {
    case "current_password_invalid":
    case "current_password_required":
      return "wrong_password";
    case "weak_password":
      return "weak_password";
    case "same_password":
      return "same_password";
  }
  return error.status === 429 ? "rate_limited" : null;
}
