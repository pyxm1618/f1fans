// Normalized sport frames for isolated probe results; no URL, audio or transcript fields.
const mapping = {
  position: { place: "position" },
  intervals: { ahead: "interval", leader: "gap_to_leader" },
  location: { x: "x", y: "y" },
  car_data: {
    speed: "speed",
    throttle: "throttle",
    brake: "brake",
    rpm: "rpm",
    gear: "n_gear",
    drs: "drs",
  },
  weather: {
    airC: "air_temperature",
    trackC: "track_temperature",
    wind: "wind_speed",
    direction: "wind_direction",
    rain: "rainfall",
    humidity: "humidity",
    pressure: "pressure",
  },
  stints: {
    compound: "compound",
    startLap: "lap_start",
    endLap: "lap_end",
    ageAtStart: "tyre_age_at_start",
  },
  pit: {
    lap: "lap_number",
    laneSec: "lane_duration",
    stationarySec: "stop_duration",
  },
  laps: {
    lap: "lap_number",
    seconds: "lap_duration",
    s1: "duration_sector_1",
    s2: "duration_sector_2",
    s3: "duration_sector_3",
  },
  race_control: {
    category: "category",
    flag: "flag",
    scope: "scope",
    sector: "sector",
    lap: "lap_number",
  },
  overtakes: {
    exchangeFrom: "overtaking_driver_number",
    exchangeTo: "overtaken_driver_number",
    exchangePosition: "position",
  },
};
const types = {
  car_data: "telemetry",
  laps: "lap",
  stints: "stint",
  race_control: "control",
  overtakes: "exchange",
  team_radio: "radio",
};
export function toFrames(endpoint, session, key, input, byLap = new Map()) {
  return input
    .filter((x) => x.session_key === session)
    .flatMap((x) => {
      // Publish a completed lap/stint only at its end. A lap start is not when its lap time became known.
      const time = Date.parse(x.date || "");
      const lapEnd =
        Number.isFinite(Date.parse(x.date_start)) &&
        typeof x.lap_duration === "number"
          ? Date.parse(x.date_start) + x.lap_duration * 1000
          : null;
      const stamp =
        endpoint === "laps"
          ? (lapEnd ?? byLap.get([x.driver_number, x.lap_number].join("/")))
          : endpoint === "stints"
            ? byLap.get([x.driver_number, x.lap_end].join("/"))
            : time;
      if (
        !Number.isFinite(stamp) ||
        (!mapping[endpoint] && endpoint !== "team_radio")
      )
        return [];
      const values =
        endpoint === "team_radio"
          ? { count: 1 }
          : Object.fromEntries(
              Object.entries(mapping[endpoint]).map(([k, v]) => [
                k,
                x[v] ?? null,
              ]),
            );
      if (endpoint === "race_control") {
        values.scope = ["Track", "Sector", "Driver"].includes(values.scope)
          ? values.scope
          : null;
        for (const k of ["sector", "lap"])
          if (!Number.isSafeInteger(values[k]) || values[k] <= 0)
            values[k] = null;
      }
      if (endpoint === "overtakes") {
        const from = x.overtaking_driver_number,
          to = x.overtaken_driver_number;
        if (
          !Number.isInteger(from) ||
          from < 0 ||
          !Number.isInteger(to) ||
          to < 0 ||
          from === to
        )
          return [];
        values.exchangeFrom = String(from);
        values.exchangeTo = String(to);
        values.cause = null;
      }
      return [
        {
          session: key,
          stamp,
          type: types[endpoint] || endpoint,
          car:
            endpoint === "overtakes"
              ? String(x.overtaking_driver_number)
              : endpoint === "race_control"
                ? Number.isSafeInteger(x.driver_number) &&
                  x.driver_number >= 0 &&
                  x.driver_number <= 999
                  ? String(x.driver_number)
                  : ""
                : x.driver_number == null
                  ? ""
                  : String(x.driver_number),
          values,
        },
      ];
    });
}
