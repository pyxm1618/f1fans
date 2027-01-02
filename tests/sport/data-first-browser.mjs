import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const root = path.resolve("dist"),
  dir = path.resolve(
    process.env.F1_DATA_FIRST_EVIDENCE || "../f1-data-first-evidence/real",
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
const origin = "http://localhost:4230",
  exceptions = [],
  external = [],
  checks = [];
await ctx.route("**/*", async (route) => {
  const req = route.request(),
    u = new URL(req.url());
  if (u.origin !== origin) {
    external.push(req.url());
    return route.abort();
  }
  if (req.method() !== "GET" || /\.(webm|mp4|mp3|wav|ogg)$/i.test(u.pathname))
    return route.abort();
  if (u.pathname.startsWith("/api/"))
    return route.fulfill({ json: { count: 0 } });
  let file = path.join(root, u.pathname);
  if (!(await fs.stat(file).catch(() => null))?.isFile())
    file = path.join(root, "index.html");
  return route.fulfill({
    path: file,
    contentType:
      {
        ".json": "application/json",
        ".html": "text/html",
        ".css": "text/css",
        ".js": "application/javascript",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
      }[path.extname(file)] || "application/octet-stream",
  });
});
const p = await ctx.newPage();
p.setDefaultTimeout(10000);
await p.clock.setFixedTime(new Date("2027-01-02T01:25:00Z"));
p.on("pageerror", (e) => exceptions.push(String(e)));
const go = async (q) => p.goto(origin + q, { waitUntil: "domcontentloaded" });
const check = (msg) => {
  checks.push(msg);
  console.log("OK", msg);
};
const screenshot = async (name, sel) => {
  if (sel) await p.locator(sel).scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(dir, name + ".png") });
  const w = await p.evaluate(() => [
    innerWidth,
    document.documentElement.scrollWidth,
    document.body.scrollWidth,
  ]);
  assert(w[1] <= w[0] + 1 && w[2] <= w[0] + 1, w);
};
const txt = (t) => p.getByText(t, { exact: false }).first().waitFor();
try {
  for (const [w, h] of [
    [390, 844],
    [1366, 900],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await go("/race-center");
    await p.locator(".sp-podium-card").last().waitFor();
    await p.locator(".sp-next-card h2").waitFor();
    assert.equal(
      await p.getByLabel("赛季", { exact: true }).inputValue(),
      "2026",
    );
    assert.match(await p.locator(".sp-feature").innerText(), /阿布扎比/);
    assert.match(await p.locator(".sp-feature").innerText(), /皮亚斯特里/);
    assert.match(await p.locator(".sp-feature").innerText(), /\+1\.672/);
    assert.match(await p.locator(".sp-next-card").innerText(), /2027.*下一站/);
    assert.match(await p.locator(".sp-next-card").innerText(), /巴林/);
    await screenshot("01-center-" + w);
    await p.locator(".sp-feature a.sp-primary-link").click();
    await p.locator("#obs04 tbody tr").last().waitFor();
    assert.equal(await p.locator("#obs04 tbody tr").count(), 22);
    const kimi = await p
      .locator("#obs04 tbody tr")
      .filter({ hasText: "安东内利" })
      .innerText();
    assert(kimi.includes("+0.643") && kimi.includes("+2.315"), kimi);
    const norris = await p
      .locator("#obs04 tbody tr")
      .filter({ hasText: "诺里斯" })
      .innerText();
    assert.match(norris, /5\.000|5s|5 秒|\+5/);
    assert.equal(await p.locator("#obs05 tbody tr").count(), 21);
    assert.equal(await p.locator("#obs12 tbody tr").count(), 36);
    await screenshot("02-results-" + w);
    const grid = p.locator(
      '[aria-label="初始格和正式分类唯一对齐后的净排名变化；不是超车次数"]',
    );
    const gridRow = grid.locator("tbody tr").filter({ hasText: "维斯塔潘" });
    await gridRow.waitFor();
    assert.match(await gridRow.innerText(), /^4\s.*1\s+\+3\s/s);
    await p.getByText("查看排位各阶段", { exact: false }).click();
    await txt("1:23.956");
    const lap = p.getByLabel("历史圈号");
    await lap.fill("57");
    assert.match(
      await p.locator(".sp-replay-head").innerText(),
      /57 \/ 58.*维斯塔潘/s,
    );
    await lap.fill("14");
    assert.match(
      await p.locator(".sp-events").innerText(),
      /维斯塔潘.*21\.464/,
    );
    assert(!/本圈更换/.test(await p.locator(".sp-events").innerText()));
    assert.match(await p.locator("#tyre-strategy").innerText(), /报道互有冲突/);
    await lap.fill("34");
    assert.match(
      await p.locator(".sp-events").innerText(),
      /皮亚斯特里.*21\.265/,
    );
    await screenshot("03-lap-replay-" + w, "#lap-replay");
    await p.getByRole("link", { name: "赛前", exact: true }).click();
    await p.locator(".sp-circuit img").waitFor();
    // Visibility can precede loading a lazy source SVG. Wait for the
    // actual image to finish, then assert that its natural dimensions exist.
    await p.locator(".sp-circuit img").scrollIntoViewIfNeeded();
    await p.waitForFunction(() => {
      const image = document.querySelector(".sp-circuit img");
      return image?.complete && image.naturalWidth > 0;
    });
    assert(
      await p
        .locator(".sp-circuit img")
        .evaluate((x) => x.complete && x.naturalWidth > 0),
    );
    assert.match(
      await p.locator(".sp-circuit img").getAttribute("src"),
      /yas-marina-2/,
    );
    await screenshot("04-layout-" + w, ".sp-circuit");
    await p.getByRole("link", { name: "计时台", exact: true }).click();
    await txt("赛道周边气象观测");
    assert.match(
      await p.locator(".sp-weather-key").innerText(),
      /26.*58.*3\.6/s,
    );
    assert.match(await p.locator("#obs09").innerText(), /6\.18.*km/s);
    await screenshot("05-weather-" + w, "#obs09");
    await go("/archive/drivers/max-verstappen?season=2026");
    await txt("21.884");
    await screenshot("06-driver-" + w);
    await p.getByText("赛季报名技术档案", { exact: false }).click();
    await txt("Red Bull Ford Dm01");
    await p
      .getByText(/同季比较/)
      .first()
      .click();
    await txt("领奖台");
    assert.match(await p.locator("tbody tr").first().innerText(), /维斯塔潘/);
    await screenshot("07-compare-" + w);
    check(
      w +
        " data-first center, verified results/pits/qualifying/gap, lap seek, layout/weather, archive and comparison",
    );
  }
  await go("/race-center/2026/2?phase=recap&session=SPRINT");
  await p.getByLabel("历史圈号").waitFor();
  assert.match(await p.locator(".sp-replay-head").innerText(), /1 \/ 19/);
  await p.getByLabel("历史圈号").fill("13");
  assert.match(await p.locator(".sp-events").innerText(), /霍肯伯格.*安全车/);
  // Expanded actual weather coverage: sprint uses the actual time-window,
  // not the RACE observations preserved by the earlier audit.
  await p.locator("#obs09").getByText("赛道周边气象观测").waitFor();
  await p
    .locator("#obs09")
    .getByText(/SPRINT 会话计划时点/)
    .waitFor();
  assert(
    !(await p.locator("#obs09").innerText()).includes("RACE 会话计划时点"),
  );
  assert.equal(await p.locator("#modelled-weather").count(), 0);
  await screenshot("08-china-sprint", "#lap-replay");
  await p.getByLabel("会话").selectOption("RACE");
  await txt("1 / 56 圈");
  assert.match(await p.locator("#obs09").innerText(), /19\.2/);
  await go("/race-center/2025/2?phase=recap&session=RACE");
  await txt("奥康从过线第 7 升至第 5");
  const max = await p.locator("#obs04 tbody tr").count();
  assert.equal(max, 20);
  await go("/race-center/1951/4?phase=recap&session=RACE");
  await txt("逐圈领跑与赛后事件");
  assert.equal(await p.locator(".sp-podium-card.sp-position-1").count(), 2);
  await go("/race-center/2027/5?phase=overview&session=RACE");
  await txt("超出 GFS 模型");
  assert.equal(await p.locator(".sp-weather-key").count(), 0);
  assert.match(
    await p.locator(".sp-circuit img").getAttribute("src"),
    /shanghai-1/,
  );
  await go("/standings?season=2027");
  await txt("2027 暂无正式积分");
  await go("/standings");
  await txt("442");
  assert.equal(
    await p.getByLabel("赛季", { exact: true }).inputValue(),
    "2026",
  );
  await go("/data-sources");
  await txt("21 项覆盖目录");
  assert.equal(await p.locator("tbody tr").count(), 21);
  assert.deepEqual(exceptions, []);
  assert(
    !external.some((x) => /openf1|jolpi|met\.no|noaa-gfs|ncei\.noaa/i.test(x)),
  );
  check(
    "China sprint/race split, shared winners, 2027 empty and weather boundary, explicit no external data calls",
  );
  await fs.writeFile(
    path.join(dir, "checks.json"),
    JSON.stringify(
      { checks, exceptions, externalBlocked: [...new Set(external)] },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
