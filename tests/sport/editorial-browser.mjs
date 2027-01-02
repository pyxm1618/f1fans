import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const root = path.resolve("dist"),
  dir = path.resolve(
    process.env.F1_EDITORIAL_EVIDENCE || "../f1-editorial-evidence/real",
  );
await fs.mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const ctx = await browser.newContext({
  locale: "zh-CN",
  timezoneId: "Asia/Shanghai",
});
const origin = "http://localhost:4242",
  errors = [],
  external = [],
  checks = [];
let corrupt = false;
await ctx.route("**/*", async (route) => {
  const u = new URL(route.request().url());
  if (u.origin !== origin) {
    external.push(u.href);
    return route.abort();
  }
  if (
    route.request().method() !== "GET" ||
    /\.(mp4|webm|wav|mp3|ogg)$/i.test(u.pathname)
  )
    return route.abort();
  if (u.pathname.startsWith("/api/"))
    return route.fulfill({ json: { count: 0 } });
  if (corrupt && u.pathname === "/sport/modelled-weather/2026.json")
    return route.fulfill({
      json: { year: 2026, data: { "2026/2": { airMaxC: 999 } } },
    });
  let f = path.join(root, u.pathname);
  if (!(await fs.stat(f).catch(() => null))?.isFile())
    f = path.join(root, "index.html");
  return route.fulfill({
    path: f,
    contentType:
      {
        ".html": "text/html",
        ".css": "text/css",
        ".js": "application/javascript",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
      }[path.extname(f)] || "application/octet-stream",
  });
});
const p = await ctx.newPage();
p.setDefaultTimeout(10000);
p.on("pageerror", (e) => errors.push(String(e)));
const txt = (t) => p.getByText(t, { exact: false }).first().waitFor();
const go = async (y, r, s = "RACE") => {
  await p.goto(
    origin + "/race-center/" + y + "/" + r + "?phase=recap&session=" + s,
    { waitUntil: "domcontentloaded" },
  );
  await p.locator("#obs04").waitFor();
};
const shot = async (name, sel) => {
  await p.locator(sel).scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(dir, name + ".png") });
  const w = await p.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    document.body.scrollWidth,
  ]);
  assert(w[1] <= w[0] + 1 && w[2] <= w[0] + 1, w);
};
const done = (name) => {
  checks.push(name);
  console.log("OK", name);
};
try {
  for (const [w, h] of [
    [390, 844],
    [1366, 900],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await go(2026, 2);
    const event = p.locator('[data-event="2026-r02-sc1"]');
    await event.waitFor();
    assert.match(
      await event.innerText(),
      /第 10 圈.*安全车.*第 14 圈恢复比赛/s,
    );
    await event.getByRole("button", { name: "查看第 10 圈" }).click();
    assert.equal(await p.getByLabel("历史圈号").inputValue(), "10");
    assert.match(await p.locator(".sp-events").innerText(), /斯特罗尔.*安全车/);
    await shot("01-china-exact-event-" + w, ".sp-replay-card");
    await event.getByRole("button", { name: "看恢复圈" }).click();
    assert.equal(await p.getByLabel("历史圈号").inputValue(), "14");
    assert.match(await p.locator(".sp-events").innerText(), /本圈恢复比赛/);
    await p.locator("#modelled-weather").waitFor();
    assert.match(
      await p.locator("#modelled-weather").innerText(),
      /16\.5 °C.*0\.2 mm.*2\.0 h.*14\.0 km\/h/s,
    );
    assert.match(
      await p.locator("#modelled-weather").innerText(),
      /当地日.*不是实际赛道观测/s,
    );
    assert.match(await p.locator(".sp-weather-key").innerText(), /16 °C/);
    await shot("02-china-model-weather-" + w, "#modelled-weather");
    await go(2026, 6);
    const sc = p.locator('[data-event="2026-r06-sc2"]');
    await sc.waitFor();
    assert.match(
      await sc.innerText(),
      /具体圈未核定.*圈号冲突.*第 71 圈恢复比赛/s,
    );
    assert.equal(await sc.getByRole("button", { name: /查看第/ }).count(), 0);
    await shot("03-monaco-uncertain-" + w, '[data-event="2026-r06-sc2"]');
    await sc.getByRole("button", { name: "看恢复圈" }).click();
    assert.equal(await p.getByLabel("历史圈号").inputValue(), "71");
    await go(2026, 23);
    await p.locator("#tyre-strategy").waitFor();
    const max = p
      .locator("#tyre-strategy tbody tr")
      .filter({ hasText: "维斯塔潘" });
    assert.match(
      await max.innerText(),
      /旧软胎.*中性胎.*软胎.*第 14 圈.*第 34 圈.*报道互有冲突/s,
    );
    assert.match(
      await p
        .locator("#tyre-strategy tbody tr")
        .filter({ hasText: "皮亚斯特里" })
        .innerText(),
      /进站圈报道有差异/,
    );
    await p.getByLabel("历史圈号").fill("14");
    assert.match(
      await p.locator(".sp-events").innerText(),
      /维斯塔潘.*21\.464/,
    );
    assert(!/本圈更换/.test(await p.locator(".sp-events").innerText()));
    await shot("04-abu-reported-strategy-" + w, "#tyre-strategy");
    await p.getByLabel("历史圈号").fill("57");
    assert.match(
      await p.locator(".sp-events").innerText(),
      /维斯塔潘实际超越皮亚斯特里/,
    );
    assert(!/罚5秒/.test(await p.locator(".sp-events").innerText()));
    assert.match(
      await p.locator('[data-event="2026-r23-norris-5s"]').innerText(),
      /赛后.*罚5秒.*复审未改变/s,
    );
    assert.equal(await p.locator("#modelled-weather").count(), 0);
    await shot("05-abu-exact-pass-" + w, ".sp-replay-card");
    await go(2026, 22);
    await p.locator('[data-event="2026-r22-vsc1"]').waitFor();
    await p.getByLabel("历史圈号").fill("11");
    assert.match(
      await p.locator(".sp-events").innerText(),
      /第 11 圈期间.*VSC/,
    );
    assert.equal(await p.locator("#tyre-strategy tbody tr").count(), 3);
    await txt("每套胎最多27圈");
    await shot("06-qatar-vsc-rules-" + w, "#tyre-strategy");
    done(
      w +
        " source-backed exact events, uncertain starts, independent restart, daily model and distinct weather, conflicting tyre reports, postrace decisions",
    );
  }
  await go(2026, 2, "SPRINT");
  await p.getByLabel("历史圈号").fill("13");
  assert.match(await p.locator(".sp-events").innerText(), /霍肯伯格.*安全车/);
  assert.equal(
    await p
      .locator("#selected-race-events,#modelled-weather,#tyre-strategy")
      .count(),
    0,
  );
  await go(2023, 21);
  await txt("逐圈领跑与赛后事件");
  assert.equal(await p.locator("#modelled-weather").count(), 0);
  await go(2027, 5);
  await txt("尚无这节会话的正式结果");
  assert.equal(
    await p.locator("#selected-race-events,#modelled-weather").count(),
    0,
  );
  corrupt = true;
  await go(2026, 2);
  await txt("已登记的当日模型资料暂时不可用");
  assert.equal(await p.locator("#modelled-weather").count(), 0);
  corrupt = false;
  await p.getByRole("button", { name: "重试读取气象背景" }).click();
  await p.locator("#modelled-weather").waitFor();
  assert.match(await p.locator("#modelled-weather").innerText(), /16\.5 °C/);
  assert.deepEqual(errors, []);
  assert(
    !external.some((x) =>
      /lapledger|Alex-Farley|openf1|jolpi|met\.no|noaa-gfs|ncei\.noaa/.test(x),
    ),
  );
  done(
    "race/sprint/future and date conflict boundary; invalid local response fails closed, real hash retry restores exact values",
  );
  await fs.writeFile(
    path.join(dir, "checks.json"),
    JSON.stringify(
      { checks, errors, externalBlocked: [...new Set(external)] },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
