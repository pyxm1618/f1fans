/** Link only to the source-backed type actually rendered at its destination.
 * Named historical facts keep their own event identity; automatic examples
 * may advance with the real published season/session, never a fixed round. */
import {
  rows,
  sessionNames,
  type Race,
  type Season,
  type SessionBook,
  type Detail,
} from "./data";
import { href, raceName } from "./view";
import { sessionTimestamp } from "./calendar";
import {
  fastestRecords,
  sessionTimingFields,
  raceSession,
  hasHistoricalReplay,
} from "./sessionFacts";
import { averageLapSpeed } from "./HistoricalStory";
import { sessionGridFinishRows } from "./gridFinish";
import { editorialFor } from "./selectedRaceFacts";
import {
  hasCircuitSketch,
  nearbyWeatherFor,
  type WeatherBook,
} from "./HistoricalEnvironment";
import { boundForecast, type ForecastCache } from "./forecastCache";
import bundledForecasts from "./raceForecasts.json";

export type SourceScope = {
  year: number;
  season: Season | null;
  book: SessionBook | null;
  weather: WeatherBook | null;
};
export type SourceLink = { to: string; label: string; year: number };
type ScopeSession = { race: Race; session: string; detail: Detail };

function sourceSessions(s: SourceScope): ScopeSession[] {
  if (
    !s.season ||
    !s.book ||
    s.season.year !== s.year ||
    s.book.year !== s.year ||
    s.season.release !== s.book.release
  )
    return [];
  return [...s.season.races]
    .sort((a, b) => b.round - a.round)
    .flatMap((race) => {
      const detail = s.book!.detail[String(race.round)];
      return detail
        ? [...race.sessions]
            .reverse()
            .filter(([k]) => detail.results[k]?.length)
            .map(([session]) => ({ race, session, detail }))
        : [];
    });
}
function meeting(s: SourceScope) {
  if (!s.season) return null;
  const published = sourceSessions(s)[0];
  return published
    ? { race: published.race, session: published.session }
    : ([...s.season.races]
        .sort((a, b) => a.round - b.round)
        .flatMap((race) =>
          race.sessions.length ? [{ race, session: race.sessions[0][0] }] : [],
        )[0] ?? null);
}
function raceLink(
  s: SourceScope,
  race: Race,
  session: string,
  phase: string,
  anchor: string,
  label: string,
): SourceLink {
  return {
    year: s.year,
    to: href(s.year, race.round, phase, session) + (anchor ? "#" + anchor : ""),
    label:
      s.year +
      " " +
      raceName(race) +
      " · " +
      (sessionNames[session] ?? session) +
      " · " +
      label,
  };
}
function simple(s: SourceScope, to: string, label: string): SourceLink {
  return { year: s.year, to, label: s.year + " " + label };
}
function hasTiming(detail: Detail, session: string) {
  return raceSession(session)
    ? fastestRecords(detail, session).some(
        (x) => typeof x.time === "string" && !!x.time,
      )
    : (() => {
        const t = sessionTimingFields(detail, session);
        return t.records.some((x) =>
          t.fields.some((f) => f.key !== "gap" && x[f.key] != null),
        );
      })();
}
function hasGap({ detail, session }: ScopeSession) {
  return (
    raceSession(session) &&
    rows(detail.results[session], "sessions").some(
      (x) => x.gap != null || x.interval != null,
    )
  );
}
function hasNet({ detail, session, race }: ScopeSession) {
  return (
    raceSession(session) &&
    sessionGridFinishRows(detail, session, race.round).some(
      (x) => x.gain !== null,
    )
  );
}
function hasPenalty({ detail, session }: ScopeSession) {
  return (
    raceSession(session) &&
    rows(detail.results[session], "sessions").some(
      (x) =>
        (typeof x.timePenaltyMillis === "number" && x.timePenaltyMillis > 0) ||
        (typeof x.timePenalty === "string" && Number(x.timePenalty) > 0) ||
        ["DQ", "DSQ"].includes(String(x.positionText)),
    )
  );
}
export function dynamicSourceLink(
  id: string,
  s: SourceScope,
  forecast: ForecastCache | null,
  now: number,
): SourceLink | null {
  const season = s.season;
  if (!season || season.year !== s.year) return null;
  const published = sourceSessions(s);
  const find = (f: (x: ScopeSession) => boolean) => published.find(f);
  const show = (
    x: ScopeSession | undefined,
    phase: string,
    anchor: string,
    label: string,
  ) => (x ? raceLink(s, x.race, x.session, phase, anchor, label) : null);
  if (id === "01")
    return season.races.length
      ? simple(s, "/schedule?season=" + s.year, "全季赛历")
      : null;
  if (id === "02")
    return season.ds.length || season.ts.length
      ? simple(
          s,
          "/standings?season=" +
            s.year +
            (!season.ds.length ? "&group=teams" : ""),
          "已公布积分",
        )
      : null;
  if (id === "03")
    return season.races.length || season.roster.length
      ? simple(s, "/archive?season=" + s.year, "档案")
      : null;
  if (id === "04") return show(published[0], "recap", "obs04", "正式分类");
  if (id === "05")
    return show(
      find((x) => hasTiming(x.detail, x.session)),
      "timing",
      "obs05",
      "已公布计时",
    );
  if (id === "06") return show(find(hasGap), "recap", "obs04", "正式分类差距");
  if (id === "07") {
    const existing = find((x) => hasCircuitSketch(x.race));
    if (existing)
      return show(existing, "overview", "circuit-sketch", "赛道轮廓");
    const planned = [...season.races]
      .sort((a, b) => a.round - b.round)
      .find((x) => x.sessions.length && hasCircuitSketch(x));
    return planned
      ? raceLink(
          s,
          planned,
          planned.sessions[0][0],
          "overview",
          "circuit-sketch",
          "赛道轮廓",
        )
      : null;
  }
  if (id === "08")
    return show(
      find(
        (x) =>
          raceSession(x.session) &&
          fastestRecords(x.detail, x.session).some(
            (r) => averageLapSpeed(r.time, x.race.courseLength) != null,
          ),
      ),
      "timing",
      "obs05",
      "估算圈均速度",
    );
  if (id === "09")
    return show(
      find(
        (x) =>
          !!nearbyWeatherFor(s.year, x.race, x.session, true, s.weather)
            ?.observations.length,
      ),
      "timing",
      "obs09",
      "周边测站",
    );
  if (id === "10") {
    const plans = season.races
      .flatMap((race) =>
        race.sessions.map(([session, day, time]) => ({
          race,
          session,
          at: sessionTimestamp(day, time),
        })),
      )
      .filter((x) => x.at !== null && x.at > now && !x.race.classified)
      .sort((a, b) => a.at! - b.at!);
    const point = plans.find((x) => {
      const key = [s.year, x.race.round, x.session].join("/");
      const v =
        boundForecast(forecast?.entries[key], s.year, x.race, x.session, now) ??
        boundForecast(
          (bundledForecasts as Record<string, unknown>)[key],
          s.year,
          x.race,
          x.session,
          now,
        );
      return !!v && Object.keys(v.data.fields).length > 0;
    });
    return point
      ? raceLink(s, point.race, point.session, "overview", "obs10", "有效预报")
      : null;
  }
  if (id === "12")
    return show(
      find((x) => x.session === "RACE" && x.detail.pit.length > 0),
      "recap",
      "obs12",
      "进站记录",
    );
  if (id === "14") {
    const x = find(
      (x) => hasHistoricalReplay(x.detail, x.session) || hasNet(x),
    );
    return show(
      x,
      "recap",
      x && hasHistoricalReplay(x.detail, x.session)
        ? "lap-replay"
        : "grid-finish-review",
      x && hasHistoricalReplay(x.detail, x.session) ? "领跑圈段" : "起终对照",
    );
  }
  if (id === "16") {
    const m = meeting(s);
    return season.technical?.length && m
      ? raceLink(
          s,
          m.race,
          m.session,
          "technical",
          "season-technical",
          "赛季报名技术资料",
        )
      : null;
  }
  if (id === "17")
    return show(find(hasPenalty), "recap", "obs04", "正式分类处罚");
  if (id === "18") {
    const x = find((x) => x.session === "RACE" && hasNet(x));
    return x
      ? simple(
          s,
          "/analysis?tool=compare&season=" +
            s.year +
            "&round=" +
            x.race.round +
            "#obs18",
          raceName(x.race) + " · 同场比较",
        )
      : null;
  }
  if (id === "19")
    return show(
      find((x) => hasHistoricalReplay(x.detail, x.session)),
      "recap",
      "lap-replay",
      "按圈复盘",
    );
  if (id === "20") {
    const x = find((x) => hasTiming(x.detail, x.session));
    return x
      ? simple(
          s,
          "/analysis?tool=pace&season=" +
            s.year +
            "&round=" +
            x.race.round +
            "&session=" +
            encodeURIComponent(x.session) +
            "#obs20",
          raceName(x.race) +
            " · " +
            (sessionNames[x.session] ?? x.session) +
            " · 圈速比较",
        )
      : null;
  }
  if (id === "21")
    return simple(
      s,
      "/analysis?tool=strategy&season=" + s.year + "#obs21",
      "假设策略推演",
    );
  return null;
}

/** These facts and official document links have specifically named
 * historical provenance. They are not implicitly updated with the calendar. */
export function namedSourceLinks(id: string, s: SourceScope): SourceLink[] {
  if (s.year !== 2026 || !s.season || s.season.year !== 2026) return [];
  const published = sourceSessions(s);
  if (id === "11" || id === "13") {
    const candidates = published.filter(
      (x) =>
        hasHistoricalReplay(x.detail, x.session) &&
        (id === "11"
          ? editorialFor(s.year, x.race, x.session, x.detail).strategies.length
          : editorialFor(s.year, x.race, x.session, x.detail).events.length) >
          0,
    );
    return (id === "11" ? candidates : candidates.slice(0, 1)).map((x) =>
      raceLink(
        s,
        x.race,
        x.session,
        "recap",
        id === "11" ? "tyre-strategy" : "selected-race-events",
        id === "11" ? "报道策略" : "精选赛况示例",
      ),
    );
  }
  if (id === "09") {
    const x = dynamicSourceLink(id, s, null, 0);
    return x ? [x] : [];
  }
  if (id === "07") {
    const x = dynamicSourceLink(id, s, null, 0);
    return x ? [x] : [];
  }
  if (id === "16" || id === "17") {
    const abu = s.season.races.find(
      (x) =>
        x.grandPrixId === "abu-dhabi" && x.sessions.some(([k]) => k === "RACE"),
    );
    return abu
      ? [
          raceLink(
            s,
            abu,
            "RACE",
            "technical",
            id === "16" ? "obs16" : "obs17",
            id === "16" ? "官方技术原件" : "正式裁决原件",
          ),
        ]
      : [];
  }
  return [];
}
