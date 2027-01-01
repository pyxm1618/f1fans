export type SessionIdentity = {
  series: "f1";
  season: number;
  round: number;
  raceId: number;
  kind: string;
};
export type RacePhase =
  | "scheduled"
  | "cancelled"
  | "active"
  | "finished_unconfirmed"
  | "provisional"
  | "final"
  | "revised"
  | "suspended";
export function eventStatus(
  plan: { cancelled?: boolean; date: string },
  evidence:
    | { state: RacePhase; identity: SessionIdentity; at: string }[]
    | null,
  id: SessionIdentity,
) {
  if (plan.cancelled) return "cancelled";
  const match = evidence
    ?.filter(
      (e) =>
        e.identity.series === id.series &&
        e.identity.season === id.season &&
        e.identity.round === id.round &&
        e.identity.raceId === id.raceId &&
        e.identity.kind === id.kind &&
        Number.isFinite(Date.parse(e.at)),
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return match?.[0]?.state ?? "scheduled"; // Date alone never asserts that a race is active, final or provisional.
}
export function mapCar(
  identities: {
    id: string;
    number: string;
    season: number;
    session: string;
    team: string;
  }[],
  season: number,
  session: string,
  number: string,
) {
  const r = identities.filter(
    (x) => x.number === number && x.season === season && x.session === session,
  );
  return r.length === 1 ? r[0] : null;
}
export function effectiveStint(
  records: {
    startLap: number;
    endLap: number;
    compound: string | null;
    ageAtStart: number | null;
  }[],
  lap: number,
) {
  const match = records.filter((x) => lap >= x.startLap && lap <= x.endLap);
  if (match.length !== 1) return null;
  const r = match[0];
  return {
    compound: r.compound,
    age: r.ageAtStart == null ? null : r.ageAtStart + (lap - r.startLap),
  };
}
