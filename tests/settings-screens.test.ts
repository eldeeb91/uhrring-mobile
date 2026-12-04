import { describe, expect, it } from "vitest";
import { DEFAULT_FORM, collect, formOf, hoursText, parseTime } from "../src/office";
import { DEFAULT_COLOURS, THEMES, checkThemeName, coloursOfSettings, ledCss, normaliseColour, themeTitleOf } from "../src/themes";

describe("office hours", () => {
  it("reads and writes times like the PC app", () => {
    expect(parseTime("7:05")).toBe(425);
    expect(parseTime("24:00")).toBe(1440);
    expect(() => parseTime("24:01")).toThrow(/look like 07:00/);
    expect(() => parseTime("7")).toThrow();
    expect(hoursText("7:00", "18:30")).toBe("07:00-18:30");
    expect(() => hoursText("18:00", "07:00")).toThrow(/begin before they end/);
    expect(() => hoursText("24:00", "24:00")).toThrow(/before 24:00/);
  });

  it("collects the settings the clock expects", () => {
    expect(collect({ ...DEFAULT_FORM, mode: true, message: " Gone|home " })).toEqual({
      office_mode: true,
      office_hours: "07:00-18:00",
      office_days: "1111100",
      off_leds: "off",
      off_epd: "message",
      off_oled: "blank",
      off_message: "Gone|home",
    });
    expect(collect(DEFAULT_FORM).off_message).toBeNull();
    expect(() => collect({ ...DEFAULT_FORM, message: "x".repeat(49) })).toThrow(/at most 48/);
  });

  it("fills the form from the clock's settings and ignores what it does not know", () => {
    const form = formOf({ office_mode: true, office_hours: "08:30-17:00", office_days: "1000001", off_leds: "dim", off_epd: "nonsense", off_message: null });
    expect(form).toMatchObject({ mode: true, start: "08:30", end: "17:00", leds: "dim", epaper: "message", message: "" });
    expect(form.days).toEqual([true, false, false, false, false, false, true]);
  });
});

describe("colour themes", () => {
  it("accepts 6 or 8 hex digits and rejects the rest in words", () => {
    expect(normaliseColour("#FF8000")).toBe("ff800000");
    expect(normaliseColour("00000005")).toBe("00000005");
    expect(() => normaliseColour("ff80")).toThrow(/6 or 8 hex digits/);
  });

  it("shows the white LED as an addition to all three colours", () => {
    expect(ledCss("00000000")).toBe("rgb(0, 0, 0)");
    expect(ledCss("000000ff")).toBe("rgb(255, 255, 255)");
  });

  it("names the theme on the clock, else custom", () => {
    expect(themeTitleOf(DEFAULT_COLOURS)).toBe("Classic (factory)");
    expect(themeTitleOf(THEMES[1].colours)).toBe("Ocean");
    const mine = { ...DEFAULT_COLOURS, min_color: "ff00ff00" };
    expect(themeTitleOf(mine)).toBe("Custom");
    expect(themeTitleOf(mine, { Pink: mine })).toBe("Pink");
    expect(coloursOfSettings({ min_color: "oops" }).min_color).toBe(DEFAULT_COLOURS.min_color);
  });

  it("refuses names of built-in themes and empty or long ones", () => {
    expect(checkThemeName("  My   look ")).toBe("My look");
    expect(() => checkThemeName("ocean")).toThrow(/built-in/);
    expect(() => checkThemeName("Graphite")).toThrow(/built-in/);
    expect(() => checkThemeName(" ")).toThrow(/name/);
    expect(() => checkThemeName("x".repeat(25))).toThrow(/at most 24/);
  });
});
