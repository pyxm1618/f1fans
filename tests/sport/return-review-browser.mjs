import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const root = path.resolve("dist"),
  out = path.resolve(
    process.env.F1_RETURN_EVIDENCE || "../f1-return-evidence/real",
  );
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const origin = "http://localhost:4470",
  results = {};
try {
  for (const width of [390, 1366]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    await p.clock.setFixedTime(new Date("2027-01-02T01:25:00Z"));
    const external = [],
      errors = [],
      log = {};
    results[width] = log;
    p.on("pageerror", (e) => errors.push(String(e)));
    await ctx.route("**/*", async (r) => {
      const u = new URL(r.request().url());
      if (u.origin !== origin) {
        external.push(u.href);
        return r.abort();
      }
      if (
        r.request().method() !== "GET" ||
        /\.(mp4|webm|mp3|wav|ogg)$/i.test(u.pathname)
      )
        return r.abort();
      if (u.pathname.startsWith("/api/"))
        return r.fulfill({ json: { count: 0 } });
      let f = path.join(root, u.pathname);
      if (!(await fs.stat(f).catch(() => null))?.isFile())
        f = path.join(root, "index.html");
      return r.fulfill({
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
    const go = (u) => p.goto(origin + u, { waitUntil: "domcontentloaded" });
    const txt = (t) => p.getByText(t, { exact: false }).first().waitFor();
    const shot = async (name, selector) => {
      await p.locator(selector).scrollIntoViewIfNeeded();
      await p.screenshot({ path: path.join(out, width + "-" + name + ".png") });
      const w = await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(w[1] <= w[0] + 1 && w[2] <= w[0] + 1, w);
    };
    const shortcuts = async () =>
      p.locator('.sp-anchor-row a[href^="#"]').evaluateAll((xs) =>
        xs.map((a) => ({
          label: a.textContent,
          target: a.hash,
          found: !!document.querySelector(a.hash),
        })),
      );
    for (const s of ["FP1", "QUALIFYING"]) {
      await go("/race-center/2026/23?phase=timing&session=" + s);
      await p.locator("#obs05 tbody tr").first().waitFor();
      const times = await p.locator("#obs05").innerText();
      assert.match(times, /同一会话已公布分类时长/);
      assert.match(
        times,
        s === "FP1"
          ? /维斯塔潘.*1:26\.381.*25/
          : /哈贾尔.*1:24\.544.*1:24\.110.*1:23\.956/,
      );
      assert.equal(await p.locator("#obs05 tbody tr").count(), 22);
      assert.equal(
        await p.getByText("此会话未收录正式最快圈。", { exact: true }).count(),
        0,
      );
      await shot(s + "-timing", "#obs05");
      await p.getByRole("link", { name: "复盘", exact: true }).click();
      await p.locator("#obs04 tbody tr").first().waitFor();
      assert.equal(await p.locator("#obs04 tbody tr").count(), 22);
      const links = await shortcuts();
      assert(links.every((a) => a.found));
      assert.equal(
        await p
          .locator('a[href="#lap-replay"], a[href="#obs05"], a[href="#obs12"]')
          .count(),
        0,
      );
      await shot(s + "-recap", "#obs04");
      await p.getByRole("link", { name: "查看本节计时", exact: true }).click();
      await p.locator("#obs05 tbody tr").first().waitFor();
      assert(p.url().includes("session=" + s));
      log[s] = {
        timingRows: 22,
        firstRow: await p.locator("#obs05 tbody tr").first().innerText(),
        recapShortcuts: links,
      };
    }
    // Actual race and sprint are separate; their fastest and replay anchors remain available.
    for (const [s, y, n] of [
      ["RACE", 2026, 23],
      ["SPRINT", 2026, 2],
    ]) {
      await go("/race-center/" + y + "/" + n + "?phase=recap&session=" + s);
      await p.locator("#obs04 tbody tr").first().waitFor();
      const links = await shortcuts();
      assert(links.every((a) => a.found));
      assert(links.some((x) => x.target === "#lap-replay"));
      await p.getByRole("link", { name: "计时台", exact: true }).click();
      await p.locator("#obs05 tbody tr").first().waitFor();
      assert.match(
        await p.locator("#obs05").innerText(),
        s === "RACE" ? /最快圈 · 正赛/ : /最快圈 · 冲刺赛/,
      );
      log[s] = {
        fastestRows: await p.locator("#obs05 tbody tr").count(),
        recapShortcuts: links,
      };
    }
    await go("/race-center/2026/2?phase=timing&session=SQ");
    await p.locator("#obs05 tbody tr").first().waitFor();
    assert.match(
      await p.locator("#obs05").innerText(),
      /冲刺排位.*Q1.*Q2.*Q3/s,
    );
    await go("/race-center/2027/5?phase=timing&session=FP1");
    await txt("此会话未收录已公布分类计时");
    assert.equal(await p.locator("#obs05 tbody tr").count(), 0);
    await p.getByRole("link", { name: "复盘", exact: true }).click();
    await txt("尚无这节会话的正式结果。");
    assert.equal(await p.locator(".sp-anchor-row a").count(), 0);
    assert.equal(
      await p.getByRole("link", { name: "查看圈速分析", exact: true }).count(),
      0,
    );
    await go("/race-center/2027/5?phase=timing&session=SPRINT");
    await txt("此站未收录所选会话。");
    assert.equal(await p.locator("#obs05").count(), 0);
    await go("/race-center/2003/1?phase=recap&session=RACE");
    const pod = p.locator(".sp-podium-card.sp-position-3").first();
    await pod.waitFor();
    assert.match(
      await pod.innerText(),
      /初始格 P15.*实际发车（分类记载） 维修区发车/s,
    );
    assert(!/PPL/.test(await pod.innerText()));
    await shot("2003-podium", ".sp-podium-card.sp-position-3");
    log.kimi = await pod.innerText();
    await go("/archive/drivers/kimi-raikkonen?season=2003");
    const driver = p
      .locator("tbody tr")
      .filter({ has: p.locator('a[href*="/race-center/2003/1?"]') });
    await driver.waitFor();
    assert.match(
      await driver.innerText(),
      /初始格 P15.*实际发车（分类记载） 维修区发车/s,
    );
    await driver.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(out, width + "-2003-driver.png") });
    log.kimiArchive = await driver.innerText();
    await go("/race-center/2025/21?phase=recap&session=RACE");
    await pod.waitFor();
    assert.match(
      await pod.innerText(),
      /初始格 维修区发车.*实际发车（分类记载） 维修区发车/s,
    );
    assert(!/PPL/.test(await pod.innerText()));
    await go("/race-center/1951/4?phase=recap&session=RACE");
    const fangio = p
      .locator(".sp-podium-card")
      .filter({ hasText: "Juan Manuel Fangio" });
    await fangio.waitFor();
    assert.match(
      await fangio.innerText(),
      /初始格 未收录.*分类赛车发车位（共享驾驶） 未收录/s,
    );
    await shot("1951-shared", ".sp-podium-card:has-text('Juan Manuel Fangio')");
    await go("/data-sources");
    const coverage = p
      .getByText("卡塔尔与阿布扎比2站6组公开报道策略", { exact: false })
      .first();
    await coverage.waitFor();
    assert.match(await coverage.innerText(), /各3组、4位不同车手/);
    assert.match(
      await p.locator("#obs11").locator("..").locator("..").innerText(),
      /2站6组.*4位不同车手/,
    );
    assert.equal(
      await p.getByText("6位车手的公开报道策略", { exact: false }).count(),
      0,
    );
    log.coverage = await coverage.innerText();
    await go("/race-center/2027/5?phase=overview&session=RACE");
    await txt("超出 GFS 模型");
    assert(!/6\.6284|6\.6 °C/.test(await p.locator("#obs10").innerText()));
    assert.equal(await p.locator("#obs10 .sp-weather-key").count(), 0);
    log.external = external;
    assert(
      !external.some((x) =>
        /openf1|jolpi|noaa-gfs|met\.no|ncei\.noaa/i.test(x),
      ),
    );
    assert.deepEqual(errors, []);
    console.log(
      "OK",
      width,
      "source-matched practice/qual, race/sprint/empty anchors, grid identity and shared, coverage count and no January forecast",
    );
    await ctx.close();
  }
  await fs.writeFile(
    path.join(out, "checks.json"),
    JSON.stringify(results, null, 2),
  );
} finally {
  await browser.close();
}
