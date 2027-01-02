/** Real compiled product follows the actual local refresh transaction's
 * pointers/status receipts. All future classifications are controlled source
 * test data and remain outside the product/public directory.
 */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
const root = path.resolve("dist");
const controls = path.resolve(
  process.env.F1_R7_CONTROLS || "../f1-r7-fix-evidence/controls",
);
const out = path.resolve(
  process.env.F1_R7_EVIDENCE || "../f1-r7-fix-evidence/browser",
);
await fs.mkdir(out, { recursive: true });
const report = JSON.parse(
  await fs.readFile(path.join(controls, "summary.json"), "utf8"),
);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const origin = "http://localhost:4296";
const results = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
try {
  for (const width of [390, 1366]) {
    let current = report.receipts[0],
      pointerReads = 0;
    const ctx = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    const p = await ctx.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    const actualClock =
      Math.max(...report.receipts.map((r) => Date.parse(r.health.checkedUTC))) +
      1000;
    await p.clock.setFixedTime(new Date(actualClock));
    await ctx.route("**/*", async (route) => {
      const u = new URL(route.request().url()),
        n = u.pathname;
      if (
        u.origin !== origin ||
        route.request().method() !== "GET" ||
        /\.(mp4|mp3|webm|wav|m4a|ogg)$/.test(n)
      )
        return route.abort();
      if (n === "/sport/refresh/active.json") {
        pointerReads++;
        return route.fulfill({ json: current.pointer });
      }
      if (n === "/sport/refresh/release-status.json")
        return route.fulfill({ json: current.health });
      if (n.startsWith("/sport/refresh/releases/")) {
        const [digest, file] = n
          .slice("/sport/refresh/releases/".length)
          .split("/");
        assert(/^[a-f0-9]{64}$/.test(digest));
        const dest = path.join(controls, "web/releases", digest);
        const manifestRaw = await fs.readFile(path.join(dest, "manifest.json"));
        assert.equal(sha(manifestRaw), digest);
        const manifest = JSON.parse(manifestRaw);
        if (file === "manifest.json")
          return route.fulfill({
            body: manifestRaw,
            contentType: "application/json",
          });
        const b = await fs.readFile(path.join(dest, file));
        assert.equal(sha(b), manifest.files[file]);
        return route.fulfill({ body: b, contentType: "application/json" });
      }
      if (n.startsWith("/api/")) return route.fulfill({ json: { count: 0 } });
      let file = path.join(root, n);
      if (!(await fs.stat(file).catch(() => null))?.isFile()) {
        if (path.extname(n)) return route.fulfill({ status: 404, body: "" });
        file = path.join(root, n.split("/")[1] + ".html");
      }
      if (!(await fs.stat(file).catch(() => null))?.isFile())
        return route.fulfill({ status: 404, body: "" });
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
    const go = async (url) =>
      p.goto(origin + url, { waitUntil: "domcontentloaded" });
    const ready = async () =>
      p.waitForFunction((release) => {
        const text = document.querySelector("main footer")?.textContent || "";
        return text.includes("自动更新快照") && text.includes("v" + release);
      }, current.pointer.release);
    const fp1 = "/race-center/2027/1?phase=timing&session=FP1";
    const snapshot = async (name) => {
      await p.screenshot({ path: path.join(out, width + "-" + name + ".png") });
      const sizes = await p.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ]);
      assert(sizes[1] <= sizes[0] + 1 && sizes[2] <= sizes[0] + 1, sizes);
    };
    await go(fp1);
    await ready();
    for (const step of report.receipts) {
      // Test same-page polling, not merely a direct reload from the final files.
      const before = pointerReads;
      current = step;
      await p.evaluate(() =>
        document.dispatchEvent(new Event("visibilitychange")),
      );
      await p.waitForFunction(() =>
        document
          .querySelector("main footer")
          ?.textContent.includes("自动更新快照"),
      );
      for (let i = 0; i < 60 && pointerReads <= before; i++)
        await p.waitForTimeout(50);
      assert(pointerReads > before, "refresh pointer not read by live page");
      await ready();
      const rows = p.locator("#obs05 tbody tr");
      await rows.first().waitFor();
      assert.equal(await rows.count(), step.FP1);
      const first = await rows.first().innerText();
      const name =
        step.FP1_first[1] === "charles-leclerc" ? "勒克莱尔" : "汉密尔顿";
      assert.match(first, new RegExp(name));
      assert.match(await p.locator("main").innerText(), /巴林/);
      await p.locator("#obs05").scrollIntoViewIfNeeded();
      await snapshot(step.input + "-FP1");

      await go("/race-center/2027/1?phase=timing&session=FP2");
      await ready();
      if (step.FP2) {
        await p.locator("#obs05 tbody tr").first().waitFor();
        assert.equal(await p.locator("#obs05 tbody tr").count(), 22);
      } else {
        // The original source calendar is a sprint weekend with no FP2.
        // A refused incomplete successor must not invent this new session.
        await p.getByText("此站未收录所选会话。", { exact: true }).waitFor();
        assert.equal(await p.locator("select option[value=FP2]").count(), 0);
        assert.equal(await p.locator("#obs05 tbody tr").count(), 0);
      }
      await go("/schedule?season=2027");
      await ready();
      await p.locator(".sp-list article").first().waitFor();
      assert.equal(await p.locator(".sp-list article").count(), step.events);
      assert.match(
        await p.locator(".sp-list article").first().innerText(),
        /巴林/,
      );
      if (step.events === 23) {
        assert.match(
          await p.locator(".sp-list article").last().innerText(),
          /荷兰/,
        );
        assert.equal(
          await p
            .locator('.sp-list article a[href^="/race-center/2027/24?"]')
            .count(),
          0,
        );
        const year = JSON.parse(
          await fs.readFile(
            path.join(
              controls,
              "web/releases",
              step.pointer.manifestSHA256,
              "2027.json",
            ),
            "utf8",
          ),
        );
        const moved = year.races.find(
          (r) => r.round === report.plannedChange.movedRound,
        );
        assert.equal(moved.date, report.plannedChange.newDate);
        const expectedBJ = moved.time
          ? new Intl.DateTimeFormat("zh-CN", {
              timeZone: "Asia/Shanghai",
              month: "numeric",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            }).format(new Date(moved.date + "T" + moved.time + ":00Z"))
          : moved.date;
        assert(
          (await p.locator(".sp-list article").nth(1).innerText()).includes(
            expectedBJ,
          ),
        );
      }
      await go("/data-sources");
      await p
        .locator("#source-refresh-health")
        .getByText(/当前正在读取同源版本化缓存/)
        .waitFor();
      const expected = step.accepted
        ? /该缓存已核实/
        : /新发行缺少此前已公布的赛站或会话分类，保留上一已核版本，待来源核对/;
      await p.locator("#source-refresh-health").getByText(expected).waitFor();
      const status = await p.locator("#source-refresh-health").innerText();
      assert.match(status, expected);
      if (!step.accepted) await snapshot(step.input + "-incomplete-status");
      results.push({
        viewport: width,
        input: step.input,
        active: step.pointer.release,
        accepted: step.accepted,
        FP1: step.FP1,
        FP2: step.FP2,
        events: step.events,
        first,
        visibleHealth: status,
      });
      await go(fp1);
      await ready();
      await p.locator("#obs05 tbody tr").first().waitFor();
    }
    // A stale check does not erase the last known incomplete-edition reason.
    await p.clock.setFixedTime(new Date(actualClock + 31 * 60000));
    await go("/data-sources");
    await p
      .locator("#source-refresh-health")
      .getByText(/当前正在读取同源版本化缓存/)
      .waitFor();
    const stale = p
      .locator("#source-refresh-health")
      .getByText(/新发行缺少此前已公布的赛站或会话分类/);
    await stale.waitFor();
    assert.match(await stale.innerText(), /检查记录已超过30分钟/);
    await snapshot("stale-incomplete");
    assert.deepEqual(errors, []);
    await ctx.close();
  }
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "summary.json"),
    JSON.stringify(
      {
        scope:
          "Actual staged release transactions and active pointers; no real 2027 claim",
        results,
      },
      null,
      2,
    ),
  );
}
assert.equal(results.length, 14);
console.log(
  "PASS",
  results.length,
  "real browser steps; both original omissions refused, normal new/corrected/planned changes accepted",
);
