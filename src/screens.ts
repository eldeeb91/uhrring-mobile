export interface ScreenChoice {
  key: string;
  title: string;
  text: string;
}

/** What the e-paper can show (the clock's `epd_screen` setting); the same list and wording as the PC app's Screens tab. */
export const SCREENS: ScreenChoice[] = [
  { key: "auto", title: "Automatic", text: "The clock chooses: the train board while it is kept fresh, otherwise the home page. The normal way." },
  { key: "home", title: "Home page", text: "The date and calendar week, today's weather and tomorrow's, the room temperature and the connection symbols." },
  { key: "trains", title: "Train board", text: "The next departures from your station, delays in red, beside the outdoor weather. The station is set in the PC app." },
  { key: "date", title: "Date only", text: "Just the weekday, the date and the week, large and calm." },
  { key: "message", title: "Funny message", text: "A message that changes every day (or your own one, set in the PC app's Office tab)." },
  { key: "blank", title: "Blank", text: "Nothing: the panel stays white. For the night, or for storing the clock." },
];

export const BRIGHTNESS_PRESETS = [10, 25, 50, 75, 100];
export const clampBrightness = (value: number): number => Math.min(100, Math.max(1, Math.round(value)));
export const clampTimezone = (value: number): number => Math.min(14, Math.max(-12, Math.round(value)));

export const formatOffset = (hours: number): string => `UTC${hours >= 0 ? "+" : "-"}${Math.abs(hours)}`;
