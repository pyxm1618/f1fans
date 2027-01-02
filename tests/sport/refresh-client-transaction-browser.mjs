/** Real Chromium with independently checked R7 release controls.
 * 2027 published classifications are test-only; historical pages read actual
 * 2026/2025/2024 data, not third-party traffic. */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
const root = path.resolve("dist"),
  origin = "http://localhost:4296";
const control = path.resolve(
  process.env.F1_R7_CONTROLS || "../f1-r7-fix-evidence/controls",
);
const out = path.resolve(
  process.env.F1_R9_EVIDENCE || "../f1-r9-fix-evidence/client",
);
await fs.mkdir(out, { recursive: true });
const receipts = JSON.parse(
  await fs.readFile(path.join(control, "summary.json"), "utf8"),
).receipts;
const release = (tag) => receipts.find((x) => x.input === tag);
const old = release("2027.1.0"),
  added = release("2027.1.3"),
  corrected = release("2027.1.4");
const manifests = new Map();
for (const pair of [old, added, corrected]) {
  const h = pair.pointer.manifestSHA256;
  const dir = path.join(control, "web/releases", h);
  const raw = await fs.readFile(path.join(dir, "manifest.json"));
  assert.equal(createHash("sha256").update(raw).digest("hex"), h);
  manifests.set(h, { dir, m: JSON.parse(raw) });
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
});
const results = [];
try {
  for (const width of [390, 1366]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 850 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(20000);
    await p.clock.setFixedTime(new Date("2027-12-28T00:00:00Z"));
    let current = old,
      fault = null,
      delayed = null,
      resume = null;
    const trace = [],
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await ctx.route("**/*", async (rr) => {
      const u = new URL(rr.request().url()),
        n = u.pathname;
      if (
        u.origin !== origin ||
        rr.request().method() !== "GET" ||
        /\.(mp3|mp4|webm|wav|ogg|m4a)$/.test(n)
      )
        return rr.abort();
      if (n === "/sport/refresh/active.json")
        return rr.fulfill({ json: current.pointer });
      if (n === "/sport/refresh/release-status.json")
        return rr.fulfill({ json: current.health });
      if (n.startsWith("/sport/refresh/releases/")) {
        const [h, f] = n.slice("/sport/refresh/releases/".length).split("/");
        const x = manifests.get(h);
        if (!x || (f !== "manifest.json" && !Object.hasOwn(x.m.files, f)))
          return rr.fulfill({ status: 404 });
        trace.push({ h, f });
        if (fault?.h === h && fault.f === f)
          return rr.fulfill({ status: fault.status, body: "isolated fault" });
        if (delayed?.h === h && delayed.f === f) {
          await new Promise((resolve) => {
            resume = resolve;
          });
          try {
            return await rr.fulfill({
              status: 503,
              body: "late old-generation failure",
            });
          } catch {
            return;
          }
        }
        const raw = await fs.readFile(path.join(x.dir, f));
        assert.equal(
          createHash("sha256").update(raw).digest("hex"),
          f === "manifest.json" ? h : x.m.files[f],
        );
        return rr.fulfill({ body: raw, contentType: "application/json" });
      }
      if (n.startsWith("/api/")) return rr.fulfill({ json: { count: 0 } });
      let f = path.join(root, n);
      if (!(await fs.stat(f).catch(() => null))?.isFile())
        f = path.extname(n) ? null : path.join(root, n.split("/")[1] + ".html");
      if (!f || !(await fs.stat(f).catch(() => null))?.isFile())
        return rr.fulfill({ status: 404 });
      return rr.fulfill({
        path: f,
        contentType:
          {
            ".js": "text/javascript",
            ".html": "text/html",
            ".css": "text/css",
            ".json": "application/json",
            ".svg": "image/svg+xml",
          }[path.extname(f)] || "application/octet-stream",
      });
    });
    const visible = () =>
      p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const rows = p.locator("#obs05 tbody tr");
    const sourceVersion = async (v) =>
      p
        .locator("main footer")
        .getByText("F1DB v" + v, { exact: true })
        .waitFor();
    const warn = p.locator("#sport-refresh-client-warning");
    const pic = async (n) =>
      p.screenshot({ path: path.join(out, width + "-" + n + ".png") });
    const horizontal = async () =>
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      );
    const nav = (n) =>
      p
        .getByRole("navigation", { name: "观赛导航" })
        .getByRole("link", { name: n, exact: true })
        .click();
    try {
      await p.goto(origin + "/race-center/2027/1?phase=timing&session=FP1");
      await sourceVersion("2027.1.0");
      await p.waitForFunction(
        () => document.querySelectorAll("#obs05 tbody tr").length === 21,
      );
      const oldRow = await rows.first().innerText();
      // A separate required slice (archive, not sessions) fails while the
      // changed classification has already arrived. Entire commit must wait.
      current = added;
      fault = {
        h: added.pointer.manifestSHA256,
        f: "archive.json",
        status: 503,
      };
      await visible();
      await warn.waitFor();
      await sourceVersion("2027.1.0");
      assert.equal(await rows.count(), 21);
      assert.equal(await rows.first().innerText(), oldRow);
      await pic("archive-failure-retains-old");
      await nav("数据说明");
      await p.getByText("21 项覆盖目录").waitFor();
      await warn.waitFor();
      const tyre = p.locator("tr").filter({ has: p.locator("#obs11") });
      await tyre.getByRole("link").first().waitFor();
      assert((await tyre.getByRole("link").all()).length === 2);
      await p.goBack();
      await p.waitForFunction(
        () => document.querySelectorAll("#obs05 tbody tr").length === 21,
      );
      await sourceVersion("2027.1.0");
      fault = null;
      await visible();
      await sourceVersion("2027.1.3");
      await warn.waitFor({ state: "detached" });
      await p.locator("select").first().selectOption("FP2");
      await p.waitForFunction(
        () => document.querySelectorAll("#obs05 tbody tr").length === 22,
      );
      await pic("recovered-new-22");
      await p.getByRole("link", { name: "复盘", exact: true }).click();
      await p.waitForURL(/phase=recap/);
      await p.locator("#obs04 tbody tr").first().waitFor();
      await p.locator("select").first().selectOption("RACE");
      await p.getByText("尚无这节会话的正式结果。", { exact: true }).waitFor();
      assert.equal(await p.locator("#obs04 tbody tr").count(), 0);
      // Same already active pointer: a newly opened historical file is
      // unavailable, and a normal visibility retry must recover it.
      await nav("赛历");
      fault = { h: added.pointer.manifestSHA256, f: "2025.json", status: 503 };
      await p.getByLabel("赛季", { exact: true }).selectOption("2025");
      await p.getByText("数据暂时无法获取", { exact: false }).first().waitFor();
      await pic("lazy-failure");
      fault = null;
      await visible();
      await p
        .getByRole("link", { name: "中国 · 上海", exact: false })
        .first()
        .waitFor();
      assert.equal(
        await p.getByLabel("赛季", { exact: true }).inputValue(),
        "2025",
      );
      // A late response for the old version cannot replace a successful
      // new snapshot acquired for the same historical page or another year.
      delayed = { h: added.pointer.manifestSHA256, f: "2024.json" };
      await p.getByLabel("赛季", { exact: true }).selectOption("2024");
      await p.waitForFunction(
        () =>
          document.querySelector('select[aria-label="赛季"]').value === "2024",
      );
      for (let i = 0; i < 40 && !resume; i++)
        await new Promise((r) => setTimeout(r, 50));
      assert(resume, "old request was genuinely pending");
      current = corrected;
      await visible();
      await p
        .getByRole("link", { name: "中国 · 上海", exact: false })
        .first()
        .waitFor();
      assert(
        trace.some(
          (t) =>
            t.h === corrected.pointer.manifestSHA256 && t.f === "2024.json",
        ),
      );
      resume();
      delayed = null;
      await p.waitForTimeout(200);
      assert.equal(
        await p.getByLabel("赛季", { exact: true }).inputValue(),
        "2024",
      );
      assert(
        await p
          .getByRole("link", { name: "中国 · 上海", exact: false })
          .first()
          .isVisible(),
      );
      assert.equal(
        await p.getByText("数据暂时无法获取", { exact: false }).count(),
        0,
      );
      await p.getByLabel("赛季", { exact: true }).selectOption("2027");
      await sourceVersion("2027.1.4");
      await p.getByLabel("赛季", { exact: true }).selectOption("2023");
      // Explicit deny of a new source cannot return another year's cache.
      // Use a previously unrequested separate year to avoid an exact cached hit.
      fault = {
        h: corrected.pointer.manifestSHA256,
        f: "2022.json",
        status: 403,
      };
      await p.getByLabel("赛季", { exact: true }).selectOption("2022");
      await p.getByText("来源未授权", { exact: false }).first().waitFor();
      assert.equal(
        await p
          .getByRole("link", { name: "中国 · 上海", exact: false })
          .count(),
        0,
      );
      fault = null;
      await visible();
      await sourceVersion("2026.23.0");
      await horizontal();
      assert.deepEqual(errors, []);
      results.push({
        width,
        protectedRows: 21,
        recoveredFP2: 22,
        validEmptyRace: true,
        samePointerRecovered: true,
        lateOldResponseIgnored: true,
        explicitDenyNoCrossYear: true,
        requests: trace,
      });
    } catch (e) {
      console.error(
        "failed view",
        width,
        p.url(),
        await p.locator("main").innerText(),
        JSON.stringify(trace),
      );
      await pic("debug-failed");
      throw e;
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
await fs.writeFile(
  path.join(out, "summary.json"),
  JSON.stringify(results, null, 2),
);
console.log(
  "PASS: two real viewports, archive/partial transaction, visibility recovery, valid empty, cross-route/old response and authorization controls",
);
