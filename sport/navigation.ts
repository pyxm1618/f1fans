import { lastHistoricalSeason, season, type Profiles } from "./data";

const archiveKey = (group: string, id: string) =>
  (group === "teams" ? "constructors" : group) + ":" + id;

/** Explicit season and season-path identities are authoritative. In auto mode,
 * choose the latest source-recorded session classification for this identity,
 * then historical archive/nomination, then scheduled archive, never a different
 * season's results. Published classification is not proof of actual start. */
export function profileSeason(
  profiles: Profiles,
  group: string,
  id: string,
  requested: string | null,
): number | null {
  if (group === "seasons") return season(id);
  if (requested !== null) return season(requested);
  const key = archiveKey(group, id);
  const known = (profiles.seasons[key] || []).filter(
    (y) => season(String(y)) === y,
  );
  const observed = (profiles.observedSeasons[key] || []).filter(
    (y) => y <= lastHistoricalSeason && known.includes(y),
  );
  const historical = known.filter((y) => y <= lastHistoricalSeason);
  const candidates = observed.length
    ? observed
    : historical.length
      ? historical
      : known;
  return candidates.length ? Math.max(...candidates) : lastHistoricalSeason;
}
export function profileHref(
  profiles: Profiles,
  group: string,
  id: string,
  requested: string | null,
) {
  const path =
    "/archive/" + encodeURIComponent(group) + "/" + encodeURIComponent(id);
  if (group === "seasons") return path;
  const year = requested ?? String(profileSeason(profiles, group, id, null));
  return path + "?season=" + encodeURIComponent(year);
}

/** In-app sport section navigation keeps an explicitly selected valid season,
 * including a race's/season archive's path identity. Unscoped entry routes keep
 * their normal defaults (historical facts or upcoming calendar respectively). */
export function sportNavigationHref(
  path: string,
  location: { pathname: string; search: string },
) {
  if (
    !/^\/(race-center|schedule|standings|archive|analysis|data-sources)$/.test(
      path,
    )
  )
    return path;
  if (
    !/^\/(race-center|schedule|standings|archive|analysis|data-sources)(\/|$)/.test(
      location.pathname,
    )
  )
    return path;
  const pathYear =
    /^\/race-center\/([^/]+)\/[^/]+$/.exec(location.pathname)?.[1] ??
    /^\/archive\/seasons\/([^/]+)$/.exec(location.pathname)?.[1];
  const request =
    pathYear ?? new URLSearchParams(location.search).get("season");
  const y = request === null ? null : season(request);
  return y === null ? path : path + "?season=" + y;
}
