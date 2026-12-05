import "server-only";
import { NO_REAL_SMS_PROVIDER, PRODUCTION_SMS_PROVIDERS, serverEnv } from "../env";
import { ConsoleSmsProvider } from "./console";
import type { SmsProvider } from "./types";

export type { SmsProvider } from "./types";
export { ConsoleSmsProvider } from "./console";

export const SMS_PROVIDERS = ["console"] as const;
export type SmsProviderName = (typeof SMS_PROVIDERS)[number];

/**
 * Picks the provider by name. In production only a real provider is allowed:
 * "console" (prints codes to the log) and unset both throw, so a
 * misconfigured deployment fails loudly instead of leaking or dropping codes.
 */
export function createSmsProvider(
  name: SmsProviderName | undefined,
  nodeEnv: string | undefined,
): SmsProvider {
  if (nodeEnv === "production" && (!name || !PRODUCTION_SMS_PROVIDERS.includes(name))) {
    throw new Error(NO_REAL_SMS_PROVIDER);
  }
  switch (name ?? "console") {
    case "console":
      return new ConsoleSmsProvider();
  }
}

let cached: SmsProvider | undefined;

export function getSmsProvider(): SmsProvider {
  cached ??= createSmsProvider(serverEnv().SMS_PROVIDER, process.env.NODE_ENV);
  return cached;
}
