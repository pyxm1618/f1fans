// Actual product aggregation, read-only. Used by independent pinned-source oracle.
import fs from "node:fs";
import { raceClassifications } from "../../sport/data.ts";
import { stats } from "../../sport/analysis.ts";
const root = "public/sport/v1",
  out = {};
for (const file of fs
  .readdirSync(root)
  .filter((f) => f.endsWith("-sessions.json"))) {
  const book = JSON.parse(fs.readFileSync(root + "/" + file, "utf8")),
    records = raceClassifications(book);
  for (const kind of ["driverId", "constructorId"])
    for (const id of new Set(records.map((r) => r[kind])))
      out[JSON.stringify([book.year, kind, id])] = stats(records, id, kind);
}
console.log(JSON.stringify(out));
