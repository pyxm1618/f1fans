import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const root = path.resolve("dist"),
  out = path.resolve(process.env.F1_R4_EVIDENCE || "../f1-r4-evidence/browser");
await fs.mkdir(out, { recursive: true });
const origin = "http://localhost:4288";
const data = JSON.parse(
  await fs.readFile(path.join(root, "sport/v1/archive.json"), "utf8"),
);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const all = {};
try {
  for (const w of [390, 1366]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: w === 390 ? 844 : 900 },
      timezoneId: "Asia/Shanghai",
      locale: "zh-CN",
    });
    const p = await ctx.newPage(),
      errors = [],
      external = [],
      r = {};
    all[w] = r;
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.clock.setFixedTime(new Date("2027-01-02T02:36:00Z"));
    await ctx.route("**/*", async (rt) => {
      const req = rt.request(),
        u = new URL(req.url());
      if (u.origin !== origin) {
        external.push(u.hostname);
        return rt.abort();
      }
      if (
        req.method() !== "GET" ||
        /\.(mp4|webm|mp3|wav|m4a|ogg)$/i.test(u.pathname)
      )
        return rt.abort();
      if (u.pathname.startsWith("/api/"))
        return rt.fulfill({ json: { count: 0 } });
      let f = path.join(root, u.pathname);
      if (!(await fs.stat(f).catch(() => null))?.isFile()) {
        if (path.extname(u.pathname)) return rt.abort();
        f = path.join(root, u.pathname.split("/")[1] + ".html");
      }
      if (!(await fs.stat(f).catch(() => null))?.isFile()) return rt.abort();
      return rt.fulfill({
        path: f,
        contentType:
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".svg": "image/svg+xml",
            ".png": "image/png",
          }[path.extname(f)] || "application/octet-stream",
      });
    });
    const go = async (u) =>
      p.goto(origin + u, { waitUntil: "domcontentloaded" });
    const shot = async (key, scope) => {
      if (scope) await scope.scrollIntoViewIfNeeded();
      await p.screenshot({ path: path.join(out, w + "-" + key + ".png") });
      const sizes = await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(sizes[1] <= sizes[0] + 1 && sizes[2] <= sizes[0] + 1, sizes);
    };
    const profile = (g, id) =>
      p.locator('main a[href^="/archive/' + g + "/" + id + '?season="]');
    const picker = p.getByLabel("档案赛季", { exact: true });
    const sourceLoaded = async () =>
      p.locator("main footer a").first().waitFor();
    const arrival = async (g, id, y) => {
      await p.waitForURL(
        (u) =>
          u.pathname === "/archive/" + g + "/" + id &&
          u.searchParams.get("season") === String(y),
      );
      await picker.waitFor();
      assert.equal(await picker.inputValue(), String(y));
      await sourceLoaded();
      await p.waitForFunction(
        () =>
          !document
            .querySelector("main")
            .textContent.includes("正在读取同源赛季资料"),
      );
      // All visible event links must refer to the same actual selected year; none to an old or future other season.
      const eventHrefs = await p
        .locator('main tbody tr a[href^="/race-center/"]')
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      assert(
        eventHrefs.every((h) => h.startsWith("/race-center/" + y + "/")),
        eventHrefs,
      );
      return {
        year: y,
        path: new URL(p.url()).pathname,
        events: eventHrefs.length,
        driverRecords: await p.locator(".sp-driver-detail").count(),
        text: (await p.locator("main").innerText()).slice(0, 650),
      };
    };
    const query = async (g, id, q, y, explicit) => {
      await go(
        "/archive?group=" +
          g +
          (explicit === undefined ? "" : "&season=" + explicit),
      );
      await p.getByLabel("搜索档案").fill(q);
      const l = profile(g, id).last();
      await l.waitFor();
      const h = await l.getAttribute("href");
      assert.equal(h, "/archive/" + g + "/" + id + "?season=" + y);
      await l.click();
      return arrival(g, id, y);
    };
    // Same object from highlighted official standings versus ordinary/filtered archive list.
    await go("/archive");
    const featured = profile("drivers", "max-verstappen").first();
    await featured.waitFor();
    const featuredHref = await featured.getAttribute("href");
    assert.equal(featuredHref, "/archive/drivers/max-verstappen?season=2026");
    const duplicates = await p
      .locator('main a[href^="/archive/drivers/"]')
      .evaluateAll((links) => {
        const by = {};
        for (const l of links) {
          const [k] = l.getAttribute("href").split("?");
          (by[k] ||= []).push(l.getAttribute("href"));
        }
        return Object.values(by).filter((v) => v.length > 1);
      });
    assert(duplicates.length > 0);
    assert(duplicates.every((v) => new Set(v).size === 1));
    r.duplicateProfileLinks = duplicates;
    await featured.click();
    r.featured = await arrival("drivers", "max-verstappen", 2026);
    assert.equal(r.featured.driverRecords, 23);
    await p.goBack();
    await p.getByLabel("搜索档案").fill("verstappen");
    const link = profile("drivers", "max-verstappen").last();
    assert.equal(await link.getAttribute("href"), featuredHref);
    await link.click();
    r.defaultDriver = await arrival("drivers", "max-verstappen", 2026);
    assert.equal(r.defaultDriver.driverRecords, 23);
    await shot("default-driver");
    r.defaultTeam = await query("teams", "mclaren", "mclaren", 2026);
    assert.equal(r.defaultTeam.events, 23);
    await shot("default-team");
    r.defaultCircuit = await query("circuits", "shanghai", "shanghai", 2026);
    assert.equal(r.defaultCircuit.events, 1);
    await shot("default-circuit");
    // Historical identity with later nomination and no later classification.
    assert.equal(Math.max(...data.seasons["drivers:allan-mcnish"]), 2003);
    r.retired = await query("drivers", "allan-mcnish", "allan-mcnish", 2002);
    assert(r.retired.driverRecords > 0);
    await p.goBack();
    await p.getByLabel("搜索档案").waitFor();
    assert.equal(await p.getByLabel("搜索档案").inputValue(), "allan-mcnish");
    await go("/archive/drivers/michael-schumacher");
    r.deepRetired = await arrival("drivers", "michael-schumacher", 2012);
    assert(r.deepRetired.driverRecords > 0);
    await shot("retired-deep");
    // The primary and secondary nav both carry the resolved direct profile season.
    assert.equal(
      await p
        .getByRole("navigation", { name: "主导航" })
        .getByRole("link", { name: "资料", exact: true })
        .getAttribute("href"),
      "/archive?season=2012",
    );
    await p
      .getByRole("navigation", { name: "观赛导航" })
      .getByRole("link", { name: "积分", exact: true })
      .click();
    await p.waitForURL(
      (u) =>
        u.pathname === "/standings" && u.searchParams.get("season") === "2012",
    );
    await p.locator("tbody tr").first().waitFor();
    assert.equal(
      await p.getByLabel("赛季", { exact: true }).inputValue(),
      "2012",
    );
    await p.goBack();
    assert.equal(
      (await arrival("drivers", "michael-schumacher", 2012)).driverRecords,
      r.deepRetired.driverRecords,
    );
    r.nominationOnly = await query(
      "drivers",
      "satoshi-motoyama",
      "satoshi-motoyama",
      2003,
    );
    assert.equal(r.nominationOnly.driverRecords, 0);
    assert.match(r.nominationOnly.text, /暂无已公布会话分类/);
    // Explicit old and future selection, including when the identity has no record.
    r.explicitOld = await query(
      "drivers",
      "max-verstappen",
      "max-verstappen",
      2025,
      2025,
    );
    assert(r.explicitOld.driverRecords > 0);
    await shot("explicit-2025");
    r.explicitFuture = await query(
      "drivers",
      "max-verstappen",
      "verstappen",
      2027,
      2027,
    );
    assert.equal(r.explicitFuture.driverRecords, 0);
    assert.match(r.explicitFuture.text, /暂无已公布会话分类/);
    await shot("explicit-2027");
    r.explicitMissing = await query(
      "drivers",
      "michael-schumacher",
      "michael-schumacher",
      2027,
      2027,
    );
    assert.equal(r.explicitMissing.events, 0);
    assert.match(r.explicitMissing.text, /无可定位到具体分站/);
    r.futureCircuit = await query(
      "circuits",
      "shanghai",
      "shanghai",
      2027,
      2027,
    );
    assert.equal(r.futureCircuit.events, 1);
    assert.match(
      await p.locator("main tbody tr a").first().getAttribute("href"),
      /\/2027\/5\?phase=overview/,
    );
    assert.match(r.futureCircuit.text, /暂无已公布会话分类/);
    // Actual list season selector and ordinary route, then browser back.
    await go("/archive");
    await p.getByLabel("赛季", { exact: true }).selectOption("2025");
    await p.waitForURL((u) => u.searchParams.get("season") === "2025");
    await p.getByLabel("搜索档案").fill("verstappen");
    await profile("drivers", "max-verstappen").last().click();
    assert.equal(
      (await arrival("drivers", "max-verstappen", 2025)).driverRecords,
      r.explicitOld.driverRecords,
    );
    await p.goBack();
    assert.equal(
      await p.getByLabel("赛季", { exact: true }).inputValue(),
      "2025",
    );
    await p.getByLabel("赛季", { exact: true }).selectOption("auto");
    await p.waitForURL((u) => !u.searchParams.has("season"));
    assert.equal(
      await profile("drivers", "max-verstappen").last().getAttribute("href"),
      featuredHref,
    );
    // Other links: explicit selected race-year → archive → profile; standings → profile.
    await go("/race-center/2024/16?phase=recap&session=RACE");
    await p.locator("#obs04 tbody tr").first().waitFor();
    await p
      .getByRole("navigation", { name: "观赛导航" })
      .getByRole("link", { name: "资料", exact: true })
      .click();
    await p.waitForURL(
      (u) =>
        u.pathname === "/archive" && u.searchParams.get("season") === "2024",
    );
    await p.getByLabel("搜索档案").fill("verstappen");
    await profile("drivers", "max-verstappen").last().click();
    r.fromWeekend = await arrival("drivers", "max-verstappen", 2024);
    assert(r.fromWeekend.driverRecords > 0);
    await p
      .getByRole("navigation", { name: "主导航" })
      .getByRole("link", { name: "分析", exact: true })
      .click();
    await p.waitForURL(
      (u) =>
        u.pathname === "/analysis" && u.searchParams.get("season") === "2024",
    );
    await p.locator("#obs18 tbody tr").first().waitFor();
    await go("/standings?season=2025");
    await p.locator("tbody tr").first().waitFor();
    await p
      .locator('a[href="/archive/drivers/max-verstappen?season=2025"]')
      .first()
      .click();
    assert.equal(
      (await arrival("drivers", "max-verstappen", 2025)).driverRecords,
      r.explicitOld.driverRecords,
    );
    assert.deepEqual(errors, []);
    assert(
      !external.some((x) =>
        /openf1|jolpi|met\.no|noaa-gfs|ncei\.noaa/i.test(x),
      ),
      external,
    );
    console.log(
      "PASS",
      w,
      "archive actual default, retired and nomination-only, old/future explicit, same links, back, both navigations",
    );
    await ctx.close();
  }
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "checks.json"),
    JSON.stringify(all, null, 2),
  );
}
