import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bindFeed,
  feedMoment,
  publishedFeed,
  type FineFeed,
  type Grant,
} from "../../sport/feed";

test("A6 clock contract: live cutoff is source-bounded now, replay stays a separately sealed history; only valid instants bind", () => {
  const key = "isolated-clock",
    base = Date.UTC(2000, 0, 1),
    now = base + 1000;
  const grant: Grant = {
    key,
    region: "CN",
    scope: "isolated-test",
    from: base - 1000,
    expires: base + 10000,
    reference: "synthetic",
  };
  const raw: FineFeed = {
    key,
    mode: "live",
    source: "synthetic",
    asOf: now,
    frames: [
      {
        session: key,
        stamp: base,
        car: "44",
        type: "position",
        values: { place: 8 },
      },
    ],
  };
  assert.equal(feedMoment(0), true); // an actual epoch observation is not a missing-value sentinel
  for (const x of [
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER,
    "2000-01-01",
  ])
    assert.equal(feedMoment(x), false);
  assert.equal(bindFeed(raw, key, grant, "isolated-test", now)?.asOf, now);
  assert.equal(
    bindFeed({ ...raw, asOf: now + 1 }, key, grant, "isolated-test", now),
    null,
  );
  assert.equal(
    bindFeed(
      { ...raw, frames: [{ ...raw.frames[0], stamp: now + 1 }] },
      key,
      grant,
      "isolated-test",
      now,
    ),
    null,
  );
  assert.equal(
    bindFeed(
      { ...raw, asOf: Number.MAX_SAFE_INTEGER },
      key,
      grant,
      "isolated-test",
      now,
    ),
    null,
  );
  assert.equal(
    bindFeed(
      { ...raw, mode: "replay", asOf: now + 5000 },
      key,
      grant,
      "isolated-test",
      now,
    )?.asOf,
    now + 5000,
  );
  assert.equal(
    bindFeed(
      { ...raw, mode: "replay", asOf: Number.MAX_SAFE_INTEGER },
      key,
      grant,
      "isolated-test",
      now,
    ),
    null,
  );
  assert.equal(
    bindFeed({ ...raw, frames: [] }, key, grant, "isolated-test", now)?.frames
      .length,
    0,
  );
  assert.equal(bindFeed(raw, key, grant, "licensed-public", now), null);
  assert.equal(publishedFeed(key, now), null);
});
