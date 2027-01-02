// Reads the built pages through a real Chromium renderer. The HTTP interception below
// is an offline host for exact dist artifacts, not an API mock for sport facts.
// No account credentials or traffic to public sites; signup/votes use synthetic local replies.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PLAYWRIGHT_CORE_PATH || "playwright-core",
);
const evidence = path.resolve(process.env.F1_EVIDENCE || "test-output/sport");
await mkdir(evidence, { recursive: true });
const root = path.resolve("dist"),
  origin = "http://localhost:4181";
const compiled = await readFile(path.join(root, "index.html"), "utf8");
const asset = compiled.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
assert(asset);
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};
const { build } = await import("esbuild");
const fixture = (
  await build({
    entryPoints: ["tests/sport/fixture.tsx"],
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  })
).outputFiles[0].text;
const shots = [],
  checks = [],
  errors = [],
  external = [],
  posts = [];
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {}),
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});
const record = (s) => {
  checks.push(s);
  console.log("OK", s);
};
try {
  const ctx = await browser.newContext({
    locale: "zh-CN",
    timezoneId: "America/New_York",
    reducedMotion: "reduce",
  });
  let withhold = false;
  await ctx.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin !== origin) {
      external.push(url.hostname);
      return route.abort();
    }
    if (url.pathname === "/__fixture")
      return route.fulfill({
        contentType: "text/html",
        body: '<div id="root"></div><script src="/__fixture.js"></script>',
      });
    if (url.pathname === "/__fixture.js")
      return route.fulfill({
        contentType: "application/javascript",
        body: fixture,
      });
    if (url.pathname.startsWith("/api/")) {
      if (req.method() === "POST")
        posts.push([url.pathname, req.postDataJSON()]);
      return route.fulfill({
        json: url.pathname.includes("vote")
          ? { success: true, totals: { 1: 1, 2: 0, 3: 0, 4: 0 } }
          : { success: true, count: 0 },
      });
    }
    if (withhold && url.pathname === "/sport/v1/2024.json") {
      await new Promise((r) => setTimeout(r, 300));
    }
    const filename = url.pathname.replace(/^\//, "");
    if (filename.includes("..")) return route.abort();
    if (/\.(?:webm|mp4|mp3|wav|ogg)$/i.test(filename)) return route.abort();
    let file = path.join(root, filename);
    try {
      if (!(await stat(file)).isFile()) throw 0;
    } catch {
      if (/\.[a-z0-9]+$/i.test(filename))
        return route.fulfill({ status: 404, body: "" });
      const base = filename.split("/")[0];
      file = path.join(
        root,
        (base &&
        [
          "race-center",
          "archive",
          "standings",
          "schedule",
          "analysis",
          "data-sources",
          "phoenix",
          "shower-bet",
        ].includes(base)
          ? base
          : "index") + ".html",
      );
    }
    return route.fulfill({
      path: file,
      contentType: types[path.extname(file)] || "application/octet-stream",
    });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => errors.push(String(e)));
  const go = async (p) => {
    await page.goto(origin + p, { waitUntil: "domcontentloaded" });
    await page.locator("#root").waitFor();
  };
  const txt = async (text) =>
    page.getByText(text, { exact: false }).first().waitFor();
  for (const [w, h] of [
    [320, 740],
    [390, 844],
    [768, 1024],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await go("/race-center/2027/5?phase=overview&session=RACE");
    await txt("周末时刻");
    await txt("15:00");
    const vw = await page.evaluate(() => [
      innerWidth,
      document.body.scrollWidth,
      document.documentElement.scrollWidth,
    ]);
    assert(
      vw[1] <= vw[0] + 1 && vw[2] <= vw[0] + 1,
      "horizontal overflow " + vw,
    );
    await page.waitForTimeout(300);
    const name = "shanghai-" + w + "x" + h + ".png";
    await page.screenshot({ path: path.join(evidence, name) });
    shots.push(name);
    assert.equal(await page.locator("option[value=SPRINT]").count(), 0);
    record(
      w + "x" + h + " Beijing schedule, viewport, non-sprint and screenshot",
    );
  }
  await go("/schedule?season=2025&month=03");
  await txt("中国 · 上海");
  await page
    .locator("article")
    .filter({ hasText: "中国 · 上海" })
    .locator("summary")
    .click();
  assert(
    (await page.locator("a[download]").first().getAttribute("href")).includes(
      "text/calendar",
    ),
  );
  record("OBS01 public calendar, month, ICS");
  await go("/standings?season=2027");
  await txt("2027 暂无正式积分");
  await page.getByText("主动查看上一赛季").click();
  await txt("安东内利");
  await txt("442");
  await page.getByLabel("类别").selectOption("ts");
  await txt("梅赛德斯");
  record("OBS02 zero fallback; final standings and teams");
  await go("/archive?search=上海&group=circuits");
  await page.getByRole("link", { name: "上海国际赛车场" }).click();
  await txt("实际会话");
  record("OBS03 archive → actual circuit id");
  await go("/race-center/2025/2?phase=recap&session=RACE");
  await txt("奥康从过线第 7 升至第 5");
  await txt("DSQ");
  const rr = page.locator("section#obs04 tbody tr");
  assert.equal(await rr.count(), 20);
  await page.getByLabel("结果版本").selectOption("track_finish");
  await txt("奥康过线第 7");
  assert.equal(await rr.count(), 0);
  await page.getByLabel("结果版本").selectOption("provisional");
  await txt("此会话未收录该版本");
  await page.goBack();
  await txt("奥康过线第 7");
  record("OBS04 independent classification versions; back/forward history");
  await go("/race-center/2026/23?phase=timing&session=RACE");
  await txt("1:27.335");
  await txt("逐圈领跑与赛后事件");
  await txt("赛道周边气象观测");
  await page
    .getByRole("link", { name: "计时、车位、遥测等数据覆盖 →" })
    .click();
  await txt("21 项覆盖目录");
  assert.match(
    await page.locator("#obs08").locator("..").locator("..").innerText(),
    /瞬时速度.*未接入/,
  );
  record(
    "OBS05–09/13/15 real fastest lap, leader & weather facts; centralized permission boundary",
  );
  await go("/race-center/2026/23?phase=recap&session=RACE");
  await txt("21.464 s");
  await txt("21.884 s");
  await txt("精选轮胎策略");
  await txt("逐圈领跑与赛后事件");
  record(
    "OBS11/12/14/19 specific verified tyre notes, pit lane, original race leader facts",
  );
  await go("/race-center/2027/5?phase=overview&session=RACE");
  await txt("周末时刻");
  await txt("超出 GFS 模型");
  record("OBS10 no false forecast outside real source window");
  await go("/race-center/2026/23?phase=technical&session=RACE");
  await txt("30号车");
  assert.equal(await page.locator("#obs16 a").count(), 2);
  assert.equal(await page.locator("#obs17 a").count(), 1);
  record("OBS16/17 only race-bound official documents");
  await go("/analysis?season=2026&tool=compare");
  await txt("领奖台");
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByLabel("类别").selectOption("constructorId");
  await page.getByRole("cell", { name: "梅赛德斯" }).waitFor();
  record("OBS18 genuine driver & team comparison");
  await page.getByRole("button", { name: "圈速实验室" }).click();
  await txt("可比样本 0");
  record("OBS20 no fabricated clean pace");
  await page.getByRole("button", { name: "换胎策略" }).click();
  const before = await page.getByRole("status").innerText();
  await page.getByLabel("方案 B 进站圈").fill("31");
  assert.notEqual(await page.getByRole("status").innerText(), before);
  await page.getByRole("button", { name: "冠军算分" }).click();
  await page.getByLabel("距离").selectOption("lt25");
  await txt("A 6 分");
  record("OBS21 responsive strategy & reduced-distance calculations");
  await go("/data-sources");
  await txt("21 项覆盖目录");
  assert.equal(await page.locator("tbody tr").count(), 21);
  record("All 21 discoverable from sources directory");
  await go("/standings?season=2027");
  await txt("2027 暂无正式积分");
  withhold = true;
  await page.getByLabel("赛季", { exact: true }).selectOption("2024");
  await page.getByLabel("赛季", { exact: true }).selectOption("2027");
  await page.waitForTimeout(400);
  await txt("2027 暂无正式积分");
  record("late response cannot replace active season");
  await go("/race-center/2027/99");
  await txt("未收录此分站");
  await go("/not-a-route");
  await page.getByText("404", { exact: false }).first().waitFor();
  record("invalid deep link, missing route");
  await go("/");
  await page.getByRole("button", { name: "登录 / 注册" }).click();
  await txt("登录");
  await go("/phoenix");
  await page.getByText("风洞模型技师", { exact: true }).click();
  await page.getByPlaceholder("NAME_OR_ALIAS").fill("合成测试");
  await page.getByPlaceholder("WECHAT_ID / EMAIL").fill("demo@example.invalid");
  await page.getByRole("button", { name: "提交申请" }).click();
  assert(posts.some((p) => p[0] === "/api/apply"));
  record("original home login modal, Phoenix synthetic signup");
  await go("/shower-bet");
  await page.getByText("小黄鸭泡泡浴", { exact: true }).click();
  await page.waitForTimeout(250);
  assert(posts.some((p) => p[0] === "/api/vote"));
  record("original vote interaction to mock only");
  await go("/__fixture");
  await txt("原创合成");
  await txt("82.000 秒");
  await txt("84.000 秒");
  await txt("-4.00 km/h");
  await page.getByLabel("最低前车间隔").fill("4");
  await txt("X · 0 个可比圈");
  record(
    "end-to-end gated analytical feed and scope inputs; clean medians and same-layout corner delta",
  );
  const slider = page.getByLabel("回放时间");
  await slider.focus();
  await slider.press("End");
  await txt("211");
  await page.getByLabel("选择车辆").selectOption("X");
  assert.equal(
    await page
      .getByRole("region", { name: "事件日志" })
      .locator("tbody tr")
      .filter({ hasText: "156" })
      .count(),
    0,
  );
  await page.getByLabel("事件类别").selectOption("telemetry");
  await txt("DRS 未提供");
  await slider.focus();
  await slider.press("Home");
  assert.equal(
    await page
      .getByRole("region", { name: "事件日志" })
      .locator("tbody tr")
      .count(),
    0,
  );
  await page.getByLabel("倍速").selectOption("8");
  await page.getByRole("button", { name: "播放" }).click();
  await txt("211");
  record(
    "isolated real render: replay, seek, speed, driver selection, category, null DRS, no future leak",
  );
  assert(
    !external.some(
      (d) =>
        d.includes("openf1") || d.includes("jolpi") || d.includes("met.no"),
    ),
  );
  assert.deepEqual(errors, []);
  await writeFile(
    path.join(evidence, "browser.json"),
    JSON.stringify(
      {
        checks,
        shots,
        errors,
        externalBlocked: [...new Set(external)],
        mockPostPaths: posts.map((p) => p[0]),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
