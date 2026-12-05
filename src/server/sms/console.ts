import "server-only";
import type { SmsProvider } from "./types";

/** Development provider: prints the message instead of sending it. */
export class ConsoleSmsProvider implements SmsProvider {
  async send(to: string, text: string): Promise<void> {
    console.info(`[SMS to ${to}] ${text}`);
  }
}
