// Independent original synthetic timings. Test-only entry; never included by Vite's public index.
import React from "react";
import { createRoot } from "react-dom/client";
import { PaceNotebook } from "../../sport/PaceNotebook";
import { paceSamples } from "../../sport/feed";
import { Instrument } from "../../sport/Instrument";
import { bindFeed, type FineFeed } from "../../sport/feed";
const base = Date.UTC(2000, 0, 1),
  key = "synthetic/round/session";
const frames: FineFeed["frames"] = [
  {
    session: key,
    stamp: base,
    car: "X",
    type: "position",
    values: { place: 3 },
  },
  {
    session: key,
    stamp: base + 500,
    car: "X",
    type: "location",
    values: { x: 15, y: 8 },
  },
  {
    session: key,
    stamp: base + 600,
    car: "Y",
    type: "location",
    values: { x: 22, y: 7 },
  },
  {
    session: key,
    stamp: base + 1000,
    car: "X",
    type: "telemetry",
    values: { speed: 211, drs: null, brake: 0 },
  },
  {
    session: key,
    stamp: base + 2000,
    car: "Y",
    type: "telemetry",
    values: { speed: 156, drs: null },
  },
  {
    session: key,
    stamp: base + 2400,
    car: "",
    type: "control",
    values: { category: "SafetyCar", flag: "YELLOW" },
  },
  {
    session: key,
    stamp: base + 2500,
    car: "X",
    type: "position",
    values: { place: 2 },
  },
];
for (const [j, car] of ["X", "Y"].entries()) {
  for (let lap = 1; lap <= 3; lap++)
    frames.push({
      session: key,
      car,
      type: "lap",
      stamp: base + lap * 20,
      values: {
        lap,
        seconds: 80 + j * 2 + lap,
        compound: "MEDIUM",
        age: lap,
        stint: 1,
        flag: "GREEN",
        deleted: false,
        inPit: false,
        outPit: false,
        traffic: 3,
      },
    });
  for (const d of [0, 100, 200])
    frames.push({
      session: key,
      car,
      type: "lineSample",
      stamp: base + d,
      values: { layout: "test", distance: d, speed: 140 + d * 0.01 + j * 4 },
    });
}
const feed = bindFeed(
  {
    key,
    asOf: base + 3000,
    mode: "replay",
    source: "原创合成 · 仅本机验收",
    frames,
  },
  key,
  {
    key,
    region: "CN",
    from: base - 1,
    expires: base + 4000,
    reference: "fixture",
    scope: "isolated-test",
  },
  "isolated-test",
  base,
);
if (!feed) throw Error("test binding failed");
createRoot(document.getElementById("root")!).render(
  <>
    <Instrument feed={feed} />
    <PaceNotebook session={key} {...paceSamples(feed, key)} />
  </>,
);
