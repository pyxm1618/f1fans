/** Real historical model data in an isolated pre-start clock replay. The race
 * identity/time/coordinates and every forecast field are actual source data.
 * Only its already-classified flag is reset for replay, never in production.
 */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { build } from "esbuild";
const out = path.resolve(
  process.env.F1_FULL_REFRESH_EVIDENCE || "../f1-full-refresh-evidence/browser",
);
await fs.mkdir(out, { recursive: true });
const race = JSON.parse(await fs.readFile("public/sport/v1/2026.json", "utf8"))
  .races[1];
race.classified = false;
const receipt = JSON.parse(
  await fs.readFile("tests/sport/fixtures/gfs-shanghai-20260315.json", "utf8"),
);
const bundle = (
  await build({
    stdin: {
      contents: `
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { ForecastContext } from "./sport/ForecastContext";
const race=${JSON.stringify(race)};
createRoot(document.getElementById("root")).render(<MemoryRouter><ForecastContext y={2026} race={race} session="RACE"/></MemoryRouter>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
try {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date("2026-03-15T05:00:00Z") });
  let fail = false,
    requests = 0;
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    assert.equal(u.origin, "http://localhost:4263");
    if (u.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<html><div id="root"></div><script src="/fixture.js"></script></html>',
      });
    if (u.pathname === "/fixture.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: bundle,
      });
    if (u.pathname === "/sport/refresh/forecasts.json") {
      requests++;
      return fail
        ? route.fulfill({ status: 500, body: "Controlled outage" })
        : route.fulfill({ json: receipt });
    }
    return route.abort();
  });
  await page.goto("http://localhost:4263/");
  await page.getByText("15.4 °C", { exact: true }).waitFor();
  assert.match(await page.locator("#obs10").innerText(), /55\.5%/);
  assert.match(
    await page.locator("#obs10").innerText(),
    /累计预测水量 0\.0 kg\/m²/,
  );
  await page.screenshot({
    path: path.join(out, "390-genuine-gfs-prestart-replay.png"),
  });
  fail = true;
  await page.clock.fastForward(301000);
  await page.getByText(/缓存读取暂时失败/).waitFor();
  assert.equal(await page.getByText("15.4 °C", { exact: true }).count(), 1);
  const before = requests;
  await page.clock.fastForward(7200000);
  await page.locator("#obs10").waitFor({ state: "detached" });
  assert.equal(requests, before); // no post-start source request
  await fs.writeFile(
    path.join(out, "forecast-runtime.json"),
    JSON.stringify(
      {
        source:
          "Real 2026 Shanghai archived NOAA 00UTC->07UTC model; controlled pre-start replay only",
        requests,
        positive: "+15.4C, 55.5% humidity, 0.0 kg/m² actual model",
        controlledOutage: "still-valid receipt retained",
        afterRace: "forecast hidden; no further cache requests",
      },
      null,
      2,
    ),
  );
  console.log(
    "real GFS UI pre-start + controlled failure + session boundary PASS",
    requests,
  );
} finally {
  await browser.close();
}
