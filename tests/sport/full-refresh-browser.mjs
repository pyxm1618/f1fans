/** Real Chromium, exact compiled assets plus actual worker-generated immutable
 * cache. No third-party data requests during browser rendering. Actual source
 * records are compared point-by-point, not screenshots alone.
 */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const root = path.resolve("dist");
const refresh = path.resolve(
  process.env.F1_REFRESH_CACHE || "../f1-update-preview/sport/refresh",
);
const out = path.resolve(
  process.env.F1_FULL_REFRESH_EVIDENCE || "../f1-full-refresh-evidence/browser",
);
await fs.mkdir(out, { recursive: true });
const read = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const pointer = await read(path.join(refresh, "active.json"));
const cache = path.join(refresh, "releases", pointer.manifestSHA256);
const catalog = await read(path.join(cache, "2026.json"));
const book = await read(path.join(cache, "2026-sessions.json"));
const weather = await read(path.join(cache, "2026-weather.json"));
const status = await read(path.join(refresh, "release-status.json"));
const origin = "http://localhost:4296";
const errors = [],
  requests = [],
  report = { pointer, sourceStatus: status, views: {} };
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
try {
  for (const w of [390, 1366]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: w === 390 ? 844 : 900 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    let badPointer = false,
      badCalls = 0;
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) {
        requests.push(["external-blocked", u.hostname]);
        return route.abort();
      }
      if (
        route.request().method() !== "GET" ||
        /\.(mp4|mp3|webm|wav|ogg|m4a)$/.test(u.pathname)
      )
        return route.abort();
      if (u.pathname.startsWith("/api/"))
        return route.fulfill({ json: { count: 0 } });
      if (u.pathname === "/sport/refresh/active.json" && badPointer) {
        badCalls++;
        return route.fulfill({
          json: { ...pointer, manifestSHA256: "f".repeat(64) },
        });
      }
      let file = u.pathname.startsWith("/sport/refresh/")
        ? path.join(refresh, u.pathname.slice("/sport/refresh/".length))
        : path.join(root, u.pathname);
      if (!(await fs.stat(file).catch(() => null))?.isFile()) {
        if (path.extname(u.pathname))
          return route.fulfill({ status: 404, body: "" });
        file = path.join(root, u.pathname.split("/")[1] + ".html");
      }
      if (!(await fs.stat(file).catch(() => null))?.isFile())
        return route.fulfill({ status: 404, body: "" });
      if (u.pathname.startsWith("/sport/refresh/releases/"))
        requests.push(["cache", u.pathname]);
      return route.fulfill({
        path: file,
        contentType:
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".svg": "image/svg+xml",
            ".png": "image/png",
          }[path.extname(file)] || "application/octet-stream",
      });
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.setFixedTime(new Date("2027-01-02T03:42:00Z"));
    const go = async (u) =>
      p.goto(origin + u, { waitUntil: "domcontentloaded" });
    const shot = async (k, section) => {
      if (section) await p.locator(section).scrollIntoViewIfNeeded();
      await p.screenshot({ path: path.join(out, w + "-" + k + ".png") });
      const sizes = await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(sizes[1] <= sizes[0] + 1 && sizes[2] <= sizes[0] + 1, sizes);
    };
    const ready = async () =>
      p
        .locator("main footer")
        .getByText(/自动更新快照/)
        .waitFor();
    let observations = 0,
      dotd = 0,
      checks = [];
    for (const race of catalog.races) {
      const own = weather.races[race.round],
        sessions = Object.keys(own).filter(
          (k) =>
            w === 390 || k === "RACE" || race.round === 2 || race.round === 23,
        );
      await go(
        "/race-center/2026/" +
          race.round +
          "?phase=timing&session=" +
          sessions[0],
      );
      await ready();
      for (const session of sessions) {
        if (
          (await p
            .locator("select")
            .filter({ has: p.locator("option[value=RACE]") })
            .inputValue()) !== session
        )
          await p
            .locator("select")
            .filter({ has: p.locator("option[value=RACE]") })
            .selectOption(session);
        const area = p.locator("#obs09"),
          station = own[session];
        await area.getByText(new RegExp(session + " 会话计划时点")).waitFor();
        await area.locator("tbody tr").first().waitFor();
        assert.match(await area.innerText(), new RegExp(station.station));
        const actual = await area
          .locator("table")
          .first()
          .locator("tbody tr")
          .evaluateAll((trs) =>
            trs.map((tr) =>
              Array.from(tr.children).map((td) => td.textContent),
            ),
          );
        assert.equal(actual.length, station.observations.length);
        for (let i = 0; i < actual.length; i++) {
          assert.deepEqual(
            actual[i].slice(1),
            [
              "temperature",
              "relative_humidity",
              "wind_speed",
              "wind_direction",
              "sea_level_pressure",
            ].map((k) =>
              String(station.observations[i].fields[k]?.value ?? "—"),
            ),
          );
        }
        observations += actual.length;
        checks.push([race.round, session, station.station, actual.length]);
        if (session === "RACE" && [2, 15, 23].includes(race.round))
          await shot("weather-" + race.round, "#obs09");
      }
      // Every race also exposes the actual vote rows that were previously omitted.
      await go("/race-center/2026/" + race.round + "?phase=recap&session=RACE");
      await ready();
      await p.locator("#driver-of-day tbody tr").first().waitFor();
      const displayed = await p
        .locator("#driver-of-day tbody tr")
        .evaluateAll((trs) =>
          trs.map((tr) => Array.from(tr.children).map((td) => td.textContent)),
        );
      const expected = book.detail[race.round].dotd;
      assert.equal(displayed.length, expected.length);
      for (let i = 0; i < displayed.length; i++) {
        assert.equal(displayed[i][0], String(expected[i][0]));
        assert.equal(
          displayed[i][3],
          expected[i][4] === null ? "—" : String(expected[i][4]) + "%",
        );
      }
      dotd += displayed.length;
      if ([2, 23].includes(race.round))
        await shot("driver-of-day-" + race.round, "#driver-of-day");
    }
    if (w === 390) assert.equal(checks.length, 114);
    assert.equal(dotd, 115);
    // An intentionally broken version pointer cannot displace the valid cache.
    badPointer = true;
    await p.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await p.waitForTimeout(250);
    assert(badCalls >= 1);
    assert.match(await p.locator("main footer").innerText(), /自动更新快照/);
    assert.equal(
      await p.locator("#driver-of-day tbody tr").count(),
      book.detail[23].dotd.length,
    );
    badPointer = false;
    await go("/race-center/2027/5?phase=overview&session=RACE");
    // The built-in page may already show the same forecast warning while
    // the verified version transaction is loading. Wait for its actual
    // activation before inspecting the mounted section, not a transient node.
    await ready();
    await p.getByText(/超出 GFS 模型/).waitFor();
    assert.equal(await p.locator(".sp-weather-key").count(), 0);
    await shot("future-no-fabrication", "#obs10");
    await go("/data-sources");
    await p
      .locator("#source-refresh-health")
      .getByText(/当前正在读取同源版本化缓存/)
      .waitFor();
    await p
      .locator("#source-refresh-health")
      .getByText(/上次 F1DB 发行检查/)
      .waitFor();
    if (status.state === "temporary_error")
      assert.match(
        await p.locator("#source-refresh-health").innerText(),
        /来源暂时不可用|检查记录已超过30分钟/,
      );
    await shot("refresh-health", "#source-refresh-health");
    report.views[w] = {
      sessions: checks.length,
      observationRows: observations,
      driverVoteRows: dotd,
      checks,
      brokenPointerCalls: badCalls,
    };
    await fs.writeFile(
      path.join(out, "summary.json"),
      JSON.stringify({ ...report, errors, requests }, null, 2),
    );
    console.log("PASS", w, checks.length, observations, dotd);
    await ctx.close();
  }
  assert.equal(errors.length, 0, errors);
  assert(
    requests.some(
      (x) => x[0] === "cache" && x[1].endsWith("/2026-weather.json"),
    ),
  );
  assert(
    !requests.some(
      (x) =>
        x[0] === "external-blocked" &&
        /openf1|jolpi|noaa-gfs|ncei\.noaa|mesonet/i.test(x[1]),
    ),
  );
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "summary.json"),
    JSON.stringify({ ...report, errors, requests }, null, 2),
  );
}
