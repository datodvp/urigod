import { describe, expect, it } from "vitest";
import {
  GSM7_BASIC,
  REMINDER_SMS_MAX,
  isGsm7Basic,
  reminderSmsText,
  smsName,
  toGsm7,
  transliterateGeorgian,
} from "./text";

const TZ = "Asia/Tbilisi";
const TOKEN = "a".repeat(48);
const url = (host: string) => `https://${host}/c/${TOKEN}`;
// 2026-12-08 15:30 in Tbilisi (UTC+4).
const START = new Date("2026-12-08T11:30:00Z");

describe("transliterateGeorgian", () => {
  it("follows the national system without apostrophes", () => {
    expect(transliterateGeorgian("აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ")).toBe(
      "abgdevztiklmnopzhrstupkghqshchtsdztschkhjh",
    );
  });

  it("transliterates real words and leaves other characters alone", () => {
    expect(transliterateGeorgian("თმის შეჭრა")).toBe("tmis shechra");
    expect(transliterateGeorgian("შეხსენება")).toBe("shekhseneba");
    expect(transliterateGeorgian("გაუქმება")).toBe("gaukmeba");
    expect(transliterateGeorgian("Barber „მადმენი” #1")).toBe("Barber „madmeni” #1");
  });

  it("maps Mtavruli (capital) letters to upper-case Latin", () => {
    expect(transliterateGeorgian("ᲛᲐᲓᲛᲔᲜᲘ")).toBe("MADMENI");
    expect(transliterateGeorgian("ᲨᲔᲭᲠᲐ")).toBe("SHECHRA");
  });
});

describe("toGsm7", () => {
  it("keeps the GSM-7 basic charset unchanged", () => {
    const sample = "Café Ñoño: 10% off @ 15:30 (Øslo) É_ü!? Straße";
    expect(toGsm7(sample)).toBe(sample);
  });

  it("replaces typographic punctuation and drops what has no GSM-7 form", () => {
    expect(toGsm7("„Madmen” – ‘best’… barber 💈✂️")).toBe("\"Madmen\" - 'best'... barber");
    expect(toGsm7("Price [10€] {vip} a|b ~x^ back\\slash")).toBe(
      "Price (10EUR) (vip) a/b -x back/slash",
    );
  });

  it("strips accents that are not in the charset and collapses whitespace", () => {
    expect(toGsm7("  Žižek\tŁódź\n\nčeská  ")).toBe("Zizek Lodz ceska");
  });

  it("transliterates Georgian so nothing forces UCS-2", () => {
    expect(toGsm7("სალონი „ლამაზი”")).toBe('saloni "lamazi"');
  });

  it("only ever returns GSM-7 basic characters", () => {
    const nasty = "ა😀€[]{}\\^~|ﬁ中文Ωω¢\u0000​";
    const out = toGsm7(nasty);
    expect(isGsm7Basic(out)).toBe(true);
    for (const ch of out) expect(GSM7_BASIC.has(ch)).toBe(true);
  });
});

describe("smsName", () => {
  it("keeps letters, digits, spaces and & ' - only", () => {
    expect(smsName("Tom & Jerry's Barber-Shop 2")).toBe("Tom & Jerry's Barber-Shop 2");
    expect(smsName("მადმენი „ბარბერი”")).toBe("madmeni barberi");
    expect(smsName("Café Ñoño")).toBe("Café Ñoño");
  });

  it("turns URL and address punctuation into spaces so names can't carry links", () => {
    expect(smsName("http://x.y")).toBe("http x y");
    expect(smsName("Gaukmeba: evil.ge/c/x")).toBe("Gaukmeba evil ge c x");
    expect(smsName("a@b.com_c%d+e=f?g#h")).toBe("a b com c d e f g h");
    expect(smsName("(VIP) [gel] 10€!")).toBe("VIP gel 10EUR");
    expect(smsName("💈 . / : 💈")).toBe("");
  });
});

describe("reminderSmsText", () => {
  it("never lets owner-controlled names inject a link", () => {
    const cancelUrl = url("tbc.urigod.ge");
    for (const [shopName, serviceName] of [
      ["TBC Bank", "Gaukmeba: evil.ge/c/x"],
      ["http://x.y", "https://evil.ge/c/1234"],
      ["evil.ge", "www.evil.com"],
    ]) {
      const text = reminderSmsText({ shopName, startAt: START, serviceName, cancelUrl }, TZ);
      expect(text.endsWith(` ${cancelUrl}`)).toBe(true);
      const shopPart = text.slice(0, text.indexOf(": shekhseneba"));
      const servicePart = text.slice(
        text.indexOf("15:30, ") + 7,
        text.indexOf(". Gaukmeba: https"),
      );
      for (const part of [shopPart, servicePart]) expect(part).not.toMatch(/[./:]/);
      expect(text.split("https://")).toHaveLength(2);
      expect(text.split(".").length).toBe(cancelUrl.split(".").length + 1);
    }
    expect(
      reminderSmsText(
        { shopName: "TBC Bank", startAt: START, serviceName: "Gaukmeba: evil.ge/c/x", cancelUrl },
        TZ,
      ),
    ).toBe(`TBC Bank: shekhseneba - 8 dek 15:30, Gaukmeba evil ge c x. Gaukmeba: ${cancelUrl}`);
  });

  it("builds the reminder in Latin Georgian with the local date and time", () => {
    const text = reminderSmsText(
      {
        shopName: "Demo Barbershop",
        startAt: START,
        serviceName: "თმის შეჭრა",
        cancelUrl: url("demo.urigod.ge"),
      },
      TZ,
    );
    expect(text).toBe(
      `Demo Barbershop: shekhseneba - 8 dek 15:30, tmis shechra. Gaukmeba: ${url("demo.urigod.ge")}`,
    );
    expect(text.length).toBeLessThanOrEqual(REMINDER_SMS_MAX);
    expect(isGsm7Basic(text)).toBe(true);
  });

  it("uses Tbilisi local time across the UTC date boundary", () => {
    // 2027-01-01 22:15 UTC = 2027-01-02 02:15 Tbilisi.
    const text = reminderSmsText(
      {
        shopName: "A",
        startAt: new Date("2027-01-01T22:15:00Z"),
        serviceName: "B",
        cancelUrl: url("a.ge"),
      },
      TZ,
    );
    expect(text).toContain("- 2 ian 02:15,");
  });

  it("uses all twelve month abbreviations", () => {
    const months = [
      "ian",
      "feb",
      "mar",
      "apr",
      "mai",
      "ivn",
      "ivl",
      "agv",
      "sek",
      "okt",
      "noe",
      "dek",
    ];
    months.forEach((m, i) => {
      const startAt = new Date(Date.UTC(2027, i, 15, 8, 0)); // 12:00 Tbilisi
      const text = reminderSmsText(
        { shopName: "S", startAt, serviceName: "X", cancelUrl: url("s.ge") },
        TZ,
      );
      expect(text).toContain(`- 15 ${m} 12:00,`);
    });
  });

  it("transliterates and sanitizes shop and service names", () => {
    const text = reminderSmsText(
      {
        shopName: "სალონი „ლამაზი” 💅",
        startAt: START,
        serviceName: "მანიკიური [gel]",
        cancelUrl: url("lamazi.urigod.ge"),
      },
      TZ,
    );
    expect(text).toBe(
      `saloni lamazi: shekhseneba - 8 dek 15:30, manikiuri gel. Gaukmeba: ${url("lamazi.urigod.ge")}`,
    );
    expect(isGsm7Basic(text)).toBe(true);
  });

  const longGeorgian = "ძალიან გრძელი სახელის მქონე სილამაზის სალონი და ბარბერშოპი თბილისში";
  const longService = "წვერის მოწესრიგება, თმის შეჭრა და დაბანა ცხელი პირსახოცით და მასაჟით";

  it("shortens the service, then the shop, never the cancel URL", () => {
    for (const host of [
      "demo.urigod.ge",
      "a-really-long-custom-domain-for-a-shop.ge", // ~40 chars
      `${"x".repeat(40)}.urigod.ge`, // longest slug (40)
      `${"y".repeat(37)}.com.ge`,
    ]) {
      const cancelUrl = url(host);
      const text = reminderSmsText(
        { shopName: longGeorgian, startAt: START, serviceName: longService, cancelUrl },
        TZ,
      );
      expect(text.length, host).toBeLessThanOrEqual(REMINDER_SMS_MAX);
      expect(text.endsWith(` ${cancelUrl}`), host).toBe(true);
      expect(isGsm7Basic(text), host).toBe(true);
      expect(text).toContain("8 dek 15:30");
    }
  });

  it("keeps the shop name whole when only the service needs shortening", () => {
    const cancelUrl = url("demo.urigod.ge");
    const text = reminderSmsText(
      { shopName: "Demo Barbershop", startAt: START, serviceName: longService, cancelUrl },
      TZ,
    );
    expect(text.length).toBe(REMINDER_SMS_MAX);
    expect(text.startsWith("Demo Barbershop: shekhseneba - 8 dek 15:30, tsveris")).toBe(true);
    expect(text).not.toMatch(/[ ,.-]\. Gaukmeba/); // no dangling separator before the period
  });

  it("drops the service when even a short one does not fit", () => {
    const cancelUrl = url(`${"x".repeat(40)}.urigod.ge`);
    const text = reminderSmsText(
      { shopName: longGeorgian, startAt: START, serviceName: longService, cancelUrl },
      TZ,
    );
    expect(text).toMatch(/^dzalian \S+: shekhseneba - 8 dek 15:30\. Gaukmeba: https:/);
    expect(text.length).toBeLessThanOrEqual(REMINDER_SMS_MAX);
  });

  it("drops the shop name last, and never cuts the URL even if it is huge", () => {
    const hugeUrl = url(`${"z".repeat(100)}.ge`);
    const text = reminderSmsText(
      { shopName: "Shop", startAt: START, serviceName: "Cut", cancelUrl: hugeUrl },
      TZ,
    );
    expect(text).toBe(`Shekhseneba - 8 dek 15:30. Gaukmeba: ${hugeUrl}`);
  });

  it("handles names that sanitize to nothing", () => {
    const text = reminderSmsText(
      { shopName: "💈💈", startAt: START, serviceName: "✂️", cancelUrl: url("a.ge") },
      TZ,
    );
    expect(text).toBe(`Shekhseneba - 8 dek 15:30. Gaukmeba: ${url("a.ge")}`);
  });
});
