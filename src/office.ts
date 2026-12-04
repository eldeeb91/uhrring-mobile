/** Working hours for a clock in an office: outside them the clock rests (LEDs off, a message on the e-paper, a blank OLED). */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const LEDS: [string, string][] = [["off", "Off"], ["dim", "Very dim"], ["normal", "Unchanged"]];
export const EPAPER: [string, string][] = [
  ["message", "Funny message (changes daily)"],
  ["date", "Date only"],
  ["blank", "Blank (cleared)"],
  ["normal", "Unchanged"],
];
export const OLED: [string, string][] = [["blank", "Blank"], ["normal", "Unchanged"]];
export const MESSAGE_MAX = 48;

export interface OfficeForm {
  mode: boolean;
  start: string;
  end: string;
  days: boolean[];
  leds: string;
  epaper: string;
  oled: string;
  message: string;
}

export const DEFAULT_FORM: OfficeForm = {
  mode: false,
  start: "07:00",
  end: "18:00",
  days: [true, true, true, true, true, false, false],
  leds: "off",
  epaper: "message",
  oled: "blank",
  message: "",
};

/** Minutes after midnight of "HH:MM" ("24:00" is allowed); throws Error with a message fit to show. */
export function parseTime(text: string): number {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(text.trim());
  const [hours, minutes] = m ? [Number(m[1]), Number(m[2])] : [NaN, NaN];
  if (!m || minutes > 59 || hours > 24 || (hours === 24 && minutes)) throw new Error("times look like 07:00");
  return hours * 60 + minutes;
}

const two = (n: number) => String(n).padStart(2, "0");

/** The clock's "HH:MM-HH:MM" from two typed times. */
export function hoursText(start: string, end: string): string {
  const first = parseTime(start);
  const last = parseTime(end);
  if (first >= 1440) throw new Error("the working hours must begin before 24:00");
  if (first >= last) throw new Error("the working hours must begin before they end");
  return `${two(Math.floor(first / 60))}:${two(first % 60)}-${two(Math.floor(last / 60))}:${two(last % 60)}`;
}

/** The clock settings to send, from the form; throws Error with a message fit to show. */
export function collect(form: OfficeForm): Record<string, unknown> {
  const message = form.message.trim();
  if ([...message].length > MESSAGE_MAX) throw new Error(`the message may have at most ${MESSAGE_MAX} characters`);
  return {
    office_mode: form.mode,
    office_hours: hoursText(form.start, form.end),
    office_days: form.days.map((d) => (d ? "1" : "0")).join(""),
    off_leds: form.leds,
    off_epd: form.epaper,
    off_oled: form.oled,
    off_message: message || null,
  };
}

/** The form for the settings a clock reports (what it does not report stays as in `base`). */
export function formOf(settings: Record<string, any> | null, base: OfficeForm = DEFAULT_FORM): OfficeForm {
  const s = settings ?? {};
  const form = { ...base, days: [...base.days] };
  if (typeof s.office_mode === "boolean") form.mode = s.office_mode;
  if (typeof s.office_hours === "string" && s.office_hours.includes("-")) {
    const [start, end] = s.office_hours.split("-", 2);
    form.start = start;
    form.end = end;
  }
  if (typeof s.office_days === "string" && s.office_days.length === 7) form.days = [...s.office_days].map((c) => c === "1");
  if (LEDS.some(([k]) => k === s.off_leds)) form.leds = s.off_leds;
  if (EPAPER.some(([k]) => k === s.off_epd)) form.epaper = s.off_epd;
  if (OLED.some(([k]) => k === s.off_oled)) form.oled = s.off_oled;
  form.message = typeof s.off_message === "string" ? s.off_message : "";
  return form;
}
