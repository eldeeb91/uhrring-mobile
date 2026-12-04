import { describe, expect, it } from "vitest";
import { weatherSetLine } from "../src/clock/protocol";
import { UnknownPlace, WeatherError, describeWeather, fetchWeather, jsonFetcher, locate, roundHalfEven, weatherDue } from "../src/weather";

// Trimmed Open-Meteo replies for Graz.
const GEOCODE = { results: [{ id: 2778067, name: "Graz", latitude: 47.06667, longitude: 15.45, country: "Austria", admin1: "Styria" }], generationtime_ms: 0.4 };
const FORECAST = {
  latitude: 47.07, longitude: 15.45, timezone: "Europe/Vienna",
  current: { time: "2026-12-04T22:00", temperature_2m: 2.5, weather_code: 3 },
  daily: {
    time: ["2026-12-04", "2026-12-05"],
    weather_code: [61, 71],
    temperature_2m_max: [4.6, 1.5],
    temperature_2m_min: [-0.4, -3.6],
    precipitation_probability_max: [80, null],
  },
};

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) }) as Response;

function fakeFetch(handler: (url: string) => Response) {
  const urls: string[] = [];
  const fn = (async (url: string) => (urls.push(url), handler(url))) as unknown as typeof fetch;
  return { fetchJson: jsonFetcher(fn), urls };
}

describe("weather", () => {
  it("looks a city up and reads the forecast the way pcweather.py does", async () => {
    const { fetchJson, urls } = fakeFetch((url) => reply(url.includes("geocoding") ? GEOCODE : FORECAST));
    expect(await locate("Graz", fetchJson)).toEqual({ latitude: 47.06667, longitude: 15.45, name: "Graz, Styria, Austria" });

    const values = await fetchWeather("Bad Gleichenberg", fetchJson);
    expect(urls[1]).toBe("https://geocoding-api.open-meteo.com/v1/search?name=Bad%20Gleichenberg&count=1&format=json");
    expect(urls[2]).toBe(
      "https://api.open-meteo.com/v1/forecast?latitude=47.06667&longitude=15.45&current=temperature_2m,weather_code" +
        "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2",
    );
    // halves go to the even number like Python's round(): 2.5 -> 2, 4.6 -> 5, -0.4 -> 0, 1.5 -> 2, -3.6 -> -4
    expect(values).toEqual({ temp: 2, code: 3, hi: 5, lo: 0, rain: 80, tcode: 71, thi: 2, tlo: -4 });
    expect(roundHalfEven(-2.5)).toBe(-2);
    expect(roundHalfEven(3.5)).toBe(4);
    expect(weatherSetLine(values)).toBe('weather-set {"temp":2,"code":3,"hi":5,"lo":0,"rain":80,"tcode":71,"thi":2,"tlo":-4}');
  });

  it("tells a typo from an unreachable service and from nonsense", async () => {
    const unknown = fakeFetch(() => reply({ generationtime_ms: 0.2 })).fetchJson;
    await expect(locate("Grazz", unknown)).rejects.toBeInstanceOf(UnknownPlace);
    await expect(locate("  ", unknown)).rejects.toThrow("enter a city first");

    const down = jsonFetcher((async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch);
    await expect(locate("Graz", down)).rejects.toThrow("could not reach the weather service (Network request failed)");
    await expect(locate("Graz", fakeFetch(() => reply({}, 500)).fetchJson)).rejects.toThrow("HTTP 500");

    const odd = fakeFetch((url) => reply(url.includes("geocoding") ? GEOCODE : { current: {} })).fetchJson;
    await expect(fetchWeather("Graz", odd)).rejects.toThrow(WeatherError);
  });

  it("shows a dash, never null, for a missing value", () => {
    const text = describeWeather({ temp: 2, code: 3, hi: 5, lo: 0, rain: null as unknown as number, tcode: 71, thi: 2, tlo: -4 }).join("\n");
    expect(text).toContain("rain -");
    expect(text).not.toContain("null");
  });

  it("pushes after connecting, every 30 minutes, and again after a minute when the clock has no weather", () => {
    const base = { now: 1_000_000, pushedAt: null, statusWeather: null };
    expect(weatherDue(base)).toBe(true);
    expect(weatherDue({ ...base, retryAt: base.now + 1 })).toBe(false); // after a failure, wait
    expect(weatherDue({ ...base, pushedAt: base.now - 30_000, statusWeather: null })).toBe(false);
    expect(weatherDue({ ...base, pushedAt: base.now - 60_000, statusWeather: null })).toBe(true);
    expect(weatherDue({ ...base, pushedAt: base.now - 60_000, statusWeather: { temp: 1 } })).toBe(false);
    expect(weatherDue({ ...base, pushedAt: base.now - 30 * 60_000, statusWeather: { temp: 1 } })).toBe(true);
  });
});
