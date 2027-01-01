import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { rows } from "../../sport/data.ts";
import { relations } from "../../sport/relations.ts";
import { standingChoices, trendMatch } from "../../sport/standingIdentity.ts";
import { bjDate } from "../../sport/calendar.ts";
const root = "public/sport/v1",
  out = {};
const hash = (lines) =>
  createHash("sha256").update(lines.sort().join("\n")).digest("hex");
for (const file of fs
  .readdirSync(root)
  .filter((f) => /^\d{4}\.json$/.test(f))) {
  const s = JSON.parse(fs.readFileSync(root + "/" + file, "utf8")),
    book = JSON.parse(
      fs.readFileSync(root + "/" + s.year + "-sessions.json", "utf8"),
    );
  const rr = relations(s, book),
    events = rr.flatMap((r) =>
      r.records.map((x) =>
        JSON.stringify([
          r.round,
          r.driver,
          r.team,
          x.session,
          x.status,
          x.shared,
          x.witnessed,
        ]),
      ),
    );
  const nomination = rr.map((r) =>
    JSON.stringify([r.round, r.driver, r.team, r.nominated, r.test]),
  );
  const standings = [];
  for (const kind of ["ts", "ds"]) {
    const f = rows(s[kind], kind),
      c = standingChoices(f, kind);
    assert.equal(new Set(c.map((r) => r.id)).size, c.length);
    assert.equal(c.length, f.length);
    for (const r of f) {
      const e = c.find((x) => x.row === r);
      assert(e);
      standings.push({
        kind,
        entity: e.entity,
        engine: e.engine,
        ambiguous: e.ambiguous,
        position: r.positionText,
        points: r.points,
        trends: s.races.map((r) => {
          const m = trendMatch(
            e,
            rows(book.detail[String(r.round)][kind], kind),
          );
          return m ? [m.positionText, m.points] : null;
        }),
      });
    }
  }
  out[s.year] = {
    relations: rr.length,
    eventCount: events.length,
    eventHash: hash(events),
    nominationHash: hash(nomination),
    standings,
    races: s.races.map((r) => ({
      round: r.round,
      day: bjDate(r.date, r.time),
      winners: r.winners,
      classified: r.classified,
    })),
  };
}
console.log(JSON.stringify(out));
