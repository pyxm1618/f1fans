import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lastHistoricalSeason, latest, type Profiles } from "../../sport/data";
import {
  profileSeason,
  profileHref,
  sportNavigationHref,
} from "../../sport/navigation";
const a: Profiles = JSON.parse(
  readFileSync("public/sport/v1/archive.json", "utf8"),
);

test("one source-index rule for archive auto routes, explicit seasons and deep links", () => {
  const cases = [
    ["drivers", "max-verstappen", 2026],
    ["teams", "mclaren", 2026],
    ["circuits", "shanghai", 2026],
    ["drivers", "michael-schumacher", 2012],
    ["drivers", "allan-mcnish", 2002],
    ["teams", "larrousse", 1994],
    ["drivers", "satoshi-motoyama", 2003],
  ] as const;
  for (const [group, id, year] of cases) {
    assert.equal(profileSeason(a, group, id, null), year);
    assert.equal(
      profileHref(a, group, id, null),
      `/archive/${group}/${id}?season=${year}`,
    );
    for (const explicit of [2025, 2027]) {
      assert.equal(profileSeason(a, group, id, String(explicit)), explicit);
      assert.equal(
        profileHref(a, group, id, String(explicit)),
        `/archive/${group}/${id}?season=${explicit}`,
      );
    }
  }
  const scheduledOnly = {
    ...a,
    seasons: { ...a.seasons, "drivers:future-only": [latest] },
  };
  assert.equal(
    profileSeason(scheduledOnly, "drivers", "future-only", null),
    latest,
  );
  assert.equal(profileSeason(a, "drivers", "max-verstappen", "9999"), null);
  assert.equal(profileSeason(a, "seasons", "1983", "2027"), 1983);
  assert.equal(
    profileHref(a, "seasons", "1983", "2027"),
    "/archive/seasons/1983",
  );
  // Every observed season belongs to the exact same source's archive identity.
  for (const [k, ys] of Object.entries(a.observedSeasons))
    assert(
      ys.every((y) => a.seasons[k].includes(y) && y <= lastHistoricalSeason),
      k,
    );
});

test("generic sports navigation propagates explicit scope, not unrelated URL parameters", () => {
  const cases = [
    ["/archive?season=2025&group=teams&search=M", "2025"],
    ["/archive/drivers/max-verstappen?season=2027", "2027"],
    ["/race-center/2024/16?phase=recap&season=2027", "2024"],
    ["/archive/seasons/1951?season=2027", "1951"],
    ["/data-sources?season=2023", "2023"],
    ["/archive", ""],
    ["/", ""],
    ["/phoenix?season=2027", ""],
  ];
  for (const [source, y] of cases) {
    const u = new URL(source, "https://example.test");
    for (const to of [
      "/race-center",
      "/schedule",
      "/standings",
      "/archive",
      "/analysis",
      "/data-sources",
    ])
      assert.equal(sportNavigationHref(to, u), to + (y ? "?season=" + y : ""));
    assert.equal(sportNavigationHref("/phoenix", u), "/phoenix");
  }
});
