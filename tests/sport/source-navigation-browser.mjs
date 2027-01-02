/** R8 genuine browser navigation from the 21-item source directory.
 * Actual static 2026 source and verified isolated future-result controls.
 * No production 2027 result, external media or request.
 */
import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium } from "playwright-core";
const root = path.resolve("dist");
const out = path.resolve(
  process.env.F1_R8_EVIDENCE || "../f1-r8-fix-evidence/browser",
);
await fs.mkdir(out, { recursive: true });
const controls = path.resolve(
  process.env.F1_R7_CONTROLS || "../f1-r7-fix-evidence/controls",
);
const receipt = JSON.parse(
  await fs.readFile(path.join(controls, "summary.json"), "utf8"),
).receipts;
const sourceDir = (tag) =>
  path.join(
    controls,
    "web/releases",
    receipt.find((x) => x.input === tag).pointer.manifestSHA256,
  );
const fixtures = {
  seed: path.resolve("public/sport/v1"),
  first: path.join(
    path.resolve(
      process.env.F1_CHAMPIONSHIP_FIXTURES || "../f1-r6-fix-evidence/fixtures",
    ),
    "first",
  ),
  practice: sourceDir("2027.1.0"),
  added: sourceDir("2027.1.3"),
};
const origin = "http://localhost:4296",
  sha = (b) => createHash("sha256").update(b).digest("hex");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});
const recorded = [];
try {
  for (const width of [390, 1366]) {
    for (const [state, fixture] of Object.entries(fixtures)) {
      const raw = await fs.readFile(path.join(fixture, "manifest.json")),
        m = JSON.parse(raw),
        h = sha(raw),
        meta = m.releases[1];
      const ctx = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 },
        locale: "zh-CN",
        timezoneId: "Asia/Shanghai",
      });
      const p = await ctx.newPage(),
        errors = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      await p.clock.setFixedTime(new Date("2027-12-28T00:00:00Z"));
      await ctx.route("**/*", async (rr) => {
        const u = new URL(rr.request().url()),
          n = u.pathname;
        if (
          u.origin !== origin ||
          rr.request().method() !== "GET" ||
          /\.(mp4|mp3|webm|wav|ogg|m4a)$/.test(n)
        )
          return rr.abort();
        if (n === "/sport/refresh/active.json")
          return rr.fulfill({
            json: {
              version: 1,
              manifestSHA256: h,
              release: meta.tag.slice(1),
              publishedUTC: meta.published,
              source:
                "https://api.github.com/repos/f1db/f1db/releases?per_page=30",
            },
          });
        if (n.startsWith("/sport/refresh/releases/")) {
          const file = n.split("/").at(-1);
          if (file !== "manifest.json" && !Object.hasOwn(m.files, file))
            return rr.fulfill({ status: 404, body: "" });
          const bytes = await fs.readFile(path.join(fixture, file));
          assert.equal(
            sha(bytes),
            file === "manifest.json" ? h : m.files[file],
          );
          return rr.fulfill({ body: bytes, contentType: "application/json" });
        }
        if (n.startsWith("/api/")) return rr.fulfill({ json: { count: 0 } });
        let file = path.join(root, n);
        if (!(await fs.stat(file).catch(() => null))?.isFile()) {
          if (path.extname(n)) return rr.fulfill({ status: 404, body: "" });
          file = path.join(root, n.split("/")[1] + ".html");
        }
        if (!(await fs.stat(file).catch(() => null))?.isFile())
          return rr.fulfill({ status: 404, body: "" });
        return rr.fulfill({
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
      const row = (id) =>
        p.locator("tr").filter({ has: p.locator("#obs" + id) });
      const go = async (u) =>
        p.goto(origin + u, { waitUntil: "domcontentloaded" });
      const directory = async (query = "") => {
        await go("/data-sources" + query);
        await p
          .locator("#source-refresh-health")
          .getByText(/当前正在读取同源版本化缓存/)
          .waitFor();
        await row("11").getByRole("link").last().waitFor();
        await p.waitForFunction(
          () =>
            Array.from(document.querySelectorAll("table tbody tr")).length >=
              21 &&
            !Array.from(document.querySelectorAll("table tbody tr")).some(
              (tr) =>
                tr.textContent.includes("正在读取已核对的赛季资料") ||
                tr.textContent.includes("正在核对预报缓存"),
            ),
        );
      };
      const getLinks = async (id) =>
        row(id)
          .getByRole("link")
          .evaluateAll((a) =>
            a.map((x) => ({
              to: x.getAttribute("href"),
              label: x.textContent,
            })),
          );
      const snap = async (label) => {
        await p.screenshot({
          path: path.join(out, width + "-" + state + "-" + label + ".png"),
        });
        const size = await p.evaluate(() => [
          innerWidth,
          document.documentElement.scrollWidth,
          document.body.scrollWidth,
        ]);
        assert(size[1] <= size[0] + 1 && size[2] <= size[0] + 1, size);
      };
      await directory();
      const strategy = await getLinks("11"),
        results = await getLinks("04");
      assert.equal(strategy.length, 2);
      assert(
        strategy.every(
          (x) =>
            x.to.startsWith("/race-center/2026/") &&
            x.to.endsWith("#tyre-strategy"),
        ),
      );
      assert(
        strategy.some((x) => x.label.includes("阿布扎比")) &&
          strategy.some((x) => x.label.includes("卡塔尔")),
      );
      assert.equal(results.length, 1);
      const expected =
        state === "seed"
          ? "/2026/23?phase=recap&session=RACE#obs04"
          : state === "first"
            ? "/2027/1?phase=recap&session=RACE#obs04"
            : state === "practice"
              ? "/2027/1?phase=recap&session=FP1#obs04"
              : "/2027/1?phase=recap&session=FP2#obs04";
      assert(results[0].to.includes(expected), results);
      const all = {};
      for (let n = 1; n <= 21; n++) {
        const id = String(n).padStart(2, "0");
        all[id] = await getLinks(id);
      }
      assert.equal(all["15"].length, 1);
      assert(all["15"][0].to.startsWith("https://www.formula1.com/"));
      assert.equal(all["10"].length, 0);
      assert.match(await row("10").innerText(), /当前无有效同场预报/);
      const observed = [];
      // Full public entry branch in both real 2026 baseline and first-result
      // successor. Also inspect practice-only and latest-added-session routes.
      const ids = ["seed", "first"].includes(state)
        ? Object.keys(all)
        : ["04", "05", "06", "08", "11", "12", "14", "19", "20"];
      for (const id of ids) {
        if (id === "15") continue;
        for (const l of all[id]) {
          await go(l.to);
          await p
            .locator("main footer")
            .getByText(/自动更新快照/)
            .waitFor();
          const u = new URL(p.url());
          if (u.hash) await p.locator(u.hash).waitFor();
          let rowsCount = null;
          if (id === "04" || id === "06") {
            await p.locator("#obs04 tbody tr").first().waitFor();
            rowsCount = await p.locator("#obs04 tbody tr").count();
          }
          if (id === "05" || id === "08" || id === "20") {
            await p.locator("#obs05 tbody tr").first().waitFor();
            rowsCount = await p.locator("#obs05 tbody tr").count();
          }
          if (id === "01") {
            await p.locator(".sp-list article").first().waitFor();
            rowsCount = await p.locator(".sp-list article").count();
          }
          if (id === "02") {
            await p.locator("tbody tr").first().waitFor();
            rowsCount = await p.locator("tbody tr").count();
          }
          if (id === "03") {
            await p.locator(".sp-grid a").first().waitFor();
          }
          if (id === "07") {
            await p.locator("#circuit-sketch img").scrollIntoViewIfNeeded();
            await p.waitForFunction(
              () =>
                document.querySelector("#circuit-sketch img")?.naturalWidth > 0,
            );
          }
          if (id === "09") {
            await p.locator("#obs09 tbody tr").first().waitFor();
            rowsCount = await p
              .locator("#obs09 table")
              .first()
              .locator("tbody tr")
              .count();
          }
          if (id === "11") {
            await p.locator("#tyre-strategy tbody tr").first().waitFor();
            rowsCount = await p.locator("#tyre-strategy tbody tr").count();
            assert.equal(rowsCount, 3);
            await snap("tyres-" + l.to.split("/")[3].split("?")[0]);
          }
          if (id === "12") {
            await p.locator("#obs12 tbody tr").first().waitFor();
            rowsCount = await p.locator("#obs12 tbody tr").count();
          }
          if (id === "13") {
            await p.locator("#selected-race-events article").first().waitFor();
            rowsCount = await p
              .locator("#selected-race-events article")
              .count();
          }
          if (id === "14" || id === "19") {
            await p.locator(u.hash).waitFor();
            assert.match(await p.locator(u.hash).innerText(), /领跑|正式分类/);
          }
          if (id === "16" && u.hash === "#season-technical") {
            await p.locator("#season-technical tbody tr").first().waitFor();
            rowsCount = await p.locator("#season-technical tbody tr").count();
          }
          if (id === "16" && u.hash === "#obs16") {
            assert.equal(await p.locator("#obs16 a").count(), 2);
          }
          if (id === "17" && u.hash === "#obs04") {
            await p.locator("#obs04 tbody tr").first().waitFor();
            rowsCount = await p.locator("#obs04 tbody tr").count();
          }
          if (id === "17" && u.hash === "#obs17") {
            assert.equal(await p.locator("#obs17 a").count(), 1);
          }
          if (id === "18") {
            await p.locator("#obs18 table tbody tr").first().waitFor();
            rowsCount = await p
              .locator("#obs18 table")
              .first()
              .locator("tbody tr")
              .count();
          }
          if (id === "21") await p.locator("#obs21 input").first().waitFor();
          if (rowsCount !== null) assert(rowsCount > 0);
          if (id === "04") {
            const wanted = state === "practice" ? 21 : 22;
            assert.equal(rowsCount, wanted, state);
            await snap("official-results");
          }
          observed.push({
            id,
            link: l,
            actualURL: p.url(),
            anchor: u.hash || null,
            rows: rowsCount,
          });
        }
      }
      // Explicit season choice does not silently jump to a different dynamic
      // year. The named historical material independently remains accessible.
      await directory();
      await p.getByLabel("资料入口赛季", { exact: true }).selectOption("2026");
      await p.waitForFunction(() =>
        document
          .querySelector("tr:has(#obs04) a")
          ?.getAttribute("href")
          ?.startsWith("/race-center/2026/23?"),
      );
      assert.equal((await getLinks("11")).length, 2);
      await snap("selected-2026");
      await p.getByLabel("资料入口赛季", { exact: true }).selectOption("2027");
      if (state === "seed") {
        await row("04")
          .getByText(/所选赛季暂无此项已核资料/)
          .waitFor();
        assert.equal((await getLinks("04")).length, 0);
      } else {
        await p.waitForFunction(() =>
          document
            .querySelector("tr:has(#obs04) a")
            ?.getAttribute("href")
            ?.startsWith("/race-center/2027/1?"),
        );
      }
      if (state === "practice" || state === "added") {
        await row("12")
          .getByText(/所选赛季暂无此项已核资料/)
          .waitFor();
        assert.equal((await getLinks("12")).length, 0);
        await row("19")
          .getByText(/所选赛季暂无此项已核资料/)
          .waitFor();
        assert.equal((await getLinks("19")).length, 0);
      }
      assert.equal((await getLinks("11")).length, 2);
      await snap("selected-2027");
      await p.getByLabel("资料入口赛季", { exact: true }).selectOption("auto");
      await p.waitForFunction(
        (expected) =>
          document
            .querySelector("tr:has(#obs04) a")
            ?.getAttribute("href")
            ?.includes(expected),
        expected,
      );
      assert.deepEqual(errors, []);
      recorded.push({
        width,
        state,
        h,
        officialLink: results[0],
        strategy,
        all,
        observed,
        explicitSeason: "2026/2027/auto verified",
      });
      await ctx.close();
    }
    // The source directory's forecast link must also appear for a genuine
    // eligible model receipt, not merely go somewhere when no forecast exists.
    // Reset only the classified flag of the real Shanghai race in an isolated
    // clock replay of its genuine historical NOAA forecast (no future values).
    const seed = fixtures.seed;
    const manifest = JSON.parse(
      await fs.readFile(path.join(seed, "manifest.json"), "utf8"),
    );
    const year = JSON.parse(
      await fs.readFile(path.join(seed, "2026.json"), "utf8"),
    );
    year.races[1].classified = false;
    const changed = JSON.stringify(year);
    manifest.files["2026.json"] = sha(changed);
    const raw = JSON.stringify(manifest),
      digest = sha(raw),
      meta = manifest.releases[1];
    const forecast = JSON.parse(
      await fs.readFile(
        "tests/sport/fixtures/gfs-shanghai-20260315.json",
        "utf8",
      ),
    );
    const ctx = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
      locale: "zh-CN",
      timezoneId: "Asia/Shanghai",
    });
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date("2026-03-15T05:00:00Z"));
    await ctx.route("**/*", async (rr) => {
      const u = new URL(rr.request().url()),
        n = u.pathname;
      if (
        u.origin !== origin ||
        rr.request().method() !== "GET" ||
        /\.(mp4|mp3|webm|wav|ogg|m4a)$/.test(n)
      )
        return rr.abort();
      if (n === "/sport/refresh/active.json")
        return rr.fulfill({
          json: {
            version: 1,
            manifestSHA256: digest,
            release: meta.tag.slice(1),
            publishedUTC: meta.published,
            source:
              "https://api.github.com/repos/f1db/f1db/releases?per_page=30",
          },
        });
      if (n === "/sport/refresh/forecasts.json")
        return rr.fulfill({ json: forecast });
      if (n.startsWith("/sport/refresh/releases/")) {
        const f = n.split("/").at(-1);
        if (f === "manifest.json")
          return rr.fulfill({ body: raw, contentType: "application/json" });
        if (f === "2026.json")
          return rr.fulfill({ body: changed, contentType: "application/json" });
        if (!Object.hasOwn(manifest.files, f))
          return rr.fulfill({ status: 404, body: "" });
        const bytes = await fs.readFile(path.join(seed, f));
        assert.equal(sha(bytes), manifest.files[f]);
        return rr.fulfill({ body: bytes, contentType: "application/json" });
      }
      if (n.startsWith("/api/")) return rr.fulfill({ json: { count: 0 } });
      let file = path.join(root, n);
      if (!(await fs.stat(file).catch(() => null))?.isFile()) {
        if (path.extname(n)) return rr.fulfill({ status: 404, body: "" });
        file = path.join(root, n.split("/")[1] + ".html");
      }
      if (!(await fs.stat(file).catch(() => null))?.isFile())
        return rr.fulfill({ status: 404, body: "" });
      return rr.fulfill({
        path: file,
        contentType:
          {
            ".html": "text/html",
            ".js": "application/javascript",
            ".css": "text/css",
            ".json": "application/json",
            ".svg": "image/svg+xml",
          }[path.extname(file)] || "application/octet-stream",
      });
    });
    await p.goto(origin + "/data-sources?season=2026");
    await p
      .locator("#source-refresh-health")
      .getByText(/当前正在读取同源版本化缓存/)
      .waitFor();
    const row = p.locator("tr").filter({ has: p.locator("#obs10") });
    const link = row.getByRole("link");
    await link.waitFor();
    const want = await link.getAttribute("href");
    assert.equal(want, "/race-center/2026/2?phase=overview&session=RACE#obs10");
    await link.click();
    await p
      .locator("#obs10 .sp-weather-key")
      .getByText("15.4 °C", { exact: true })
      .waitFor();
    await p.screenshot({
      path: path.join(out, width + "-forecast-link-positive.png"),
    });
    await p.clock.setFixedTime(new Date("2026-03-15T08:00:00Z"));
    await p.goto(origin + "/data-sources?season=2026");
    await p
      .locator("#source-refresh-health")
      .getByText(/当前正在读取同源版本化缓存/)
      .waitFor();
    await row.getByText(/当前无有效同场预报/).waitFor();
    assert.equal(await link.count(), 0);
    await ctx.close();
    recorded.push({
      width,
      state: "genuine-historical-prestart-forecast-control",
      observed: [
        {
          id: "10",
          actualURL: want,
          validValue: "15.4 °C",
          afterStart: "no link",
        },
      ],
    });
  }
} finally {
  await browser.close();
  await fs.writeFile(
    path.join(out, "summary.json"),
    JSON.stringify(
      {
        scope:
          "Actual source directory baseline, controlled first race and practice publication; not real 2027 data",
        cases: recorded,
      },
      null,
      2,
    ),
  );
}
assert.equal(recorded.length, 10);
console.log(
  "PASS",
  recorded.length,
  "complete source directory scenarios; internal destinations verified",
  recorded.reduce((n, c) => n + c.observed.length, 0),
);
