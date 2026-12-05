import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { resolveShopByHost } from "@/server/shops";
import { LOCALE_COOKIE, defaultLocale, isLocale, type Locale } from "./config";

/**
 * Locale is not part of the URL (keeps shop domains clean). Order:
 *   1. the visitor's choice (cookie)
 *   2. the shop's default language (on booking sites)
 *   3. Georgian
 */
export default getRequestConfig(async () => {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  let locale: Locale = defaultLocale;

  if (isLocale(cookieLocale)) {
    locale = cookieLocale;
  } else {
    const host = (await headers()).get("host");
    const shop = host ? await resolveShopByHost(host) : null;
    if (shop) locale = shop.settings.default_locale;
  }

  return {
    locale,
    timeZone: "Asia/Tbilisi",
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
