import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsoleSmsProvider, createSmsProvider } from "./index";

afterEach(() => vi.restoreAllMocks());

describe("createSmsProvider", () => {
  it("defaults to the console provider outside production", () => {
    expect(createSmsProvider(undefined, "development")).toBeInstanceOf(ConsoleSmsProvider);
    expect(createSmsProvider(undefined, "test")).toBeInstanceOf(ConsoleSmsProvider);
    expect(createSmsProvider("console", "development")).toBeInstanceOf(ConsoleSmsProvider);
  });

  it("refuses to run without a provider in production", () => {
    expect(() => createSmsProvider(undefined, "production")).toThrow(
      /no real SMS provider configured/,
    );
  });

  it("refuses the console provider in production (it would log codes)", () => {
    expect(() => createSmsProvider("console", "production")).toThrow(
      /no real SMS provider configured/,
    );
  });
});

describe("ConsoleSmsProvider", () => {
  it("logs the recipient and text with console.info", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    await new ConsoleSmsProvider().send("+995555123456", "Demo: თქვენი კოდია 1234");
    expect(info).toHaveBeenCalledWith("[SMS to +995555123456] Demo: თქვენი კოდია 1234");
  });
});
