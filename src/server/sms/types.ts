import "server-only";

/** The only way the app sends SMS. Implementations must throw on failure. */
export interface SmsProvider {
  /** `to` is E.164, e.g. "+995555123456". */
  send(to: string, text: string): Promise<void>;
}
