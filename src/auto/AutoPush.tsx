import { useEffect } from "react";
import type { ClockSession } from "../clock/session";
import { loadBoardPrefs, loadWeatherPrefs } from "../storage";
import { BoardPusher, normaliseBoardPrefs } from "./board-auto";
import { setStatus, subscribe } from "./prefs-bus";
import { WeatherPusher, normaliseWeatherPrefs } from "./weather-auto";

const CHECK_EVERY_MS = 15_000;

/**
 * Keeps the weather and the train board of one clock pushed (when they are switched on in that clock's preferences) for as long as
 * it is mounted, whichever screen is open. Mount one per clock, with `key={clockId}`. Renders nothing.
 */
export function AutoPush({ clockId, session }: { clockId: string; session: ClockSession }) {
  useEffect(() => {
    let alive = true;
    const weather = new WeatherPusher(session, undefined, (s) => alive && setStatus("weather", clockId, s));
    const board = new BoardPusher(session, undefined, undefined, (s) => alive && setStatus("board", clockId, s));
    const tick = () => {
      void weather.tick();
      void board.tick();
    };
    const loadWeather = () =>
      void loadWeatherPrefs(clockId).then((saved) => {
        if (!alive) return;
        weather.setPrefs(normaliseWeatherPrefs(saved));
        void weather.tick();
      });
    const loadBoard = () =>
      void loadBoardPrefs(clockId).then((saved) => {
        if (!alive) return;
        board.setPrefs(normaliseBoardPrefs(saved));
        void board.tick();
      });
    loadWeather();
    loadBoard();

    const stops = [
      subscribe("weather", clockId, (e) => (e.type === "prefs" ? loadWeather() : weather.handle(e))),
      subscribe("board", clockId, (e) => (e.type === "prefs" ? loadBoard() : board.handle(e))),
      session.subscribe(tick),
    ];
    const timer = setInterval(tick, CHECK_EVERY_MS);
    return () => {
      alive = false;
      clearInterval(timer);
      stops.forEach((stop) => stop());
      setStatus("weather", clockId, undefined);
      setStatus("board", clockId, undefined);
    };
  }, [clockId, session]);

  return null;
}
