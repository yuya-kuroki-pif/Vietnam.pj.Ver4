// 画面の煙テスト。API はダミーに差し替え、本番には一切つながない。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const types = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", png: "image/png" };
const server = createServer(async (req, res) => {
  const name = new URL(req.url, "http://x").pathname.slice(1) || "index.html";
  if (!/^[\w.-]+$/.test(name)) return res.writeHead(404).end();
  try {
    const body = await readFile(new URL("../" + name, import.meta.url));
    res.writeHead(200, { "content-type": types[name.split(".").pop()] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route((url) => url.origin !== origin, (route) =>
    route.request().url().includes("/functions/v1/")
      ? route.fulfill({ json: { success: true, users: [], stores: [], patterns: [] } })
      : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await page.waitForTimeout(1500);
  assert.deepEqual(errors, [], "画面のスクリプトでエラー");
  assert.ok(await page.locator("#menuToggleBtn").isVisible(), "メニューが見えない");
  // 共通の色 (pif-ui.css) が読み込まれ、上の行に画面の名前が出ている
  assert.notEqual(await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--pif-primary").trim()), "", "pif-ui.css が読めていない");
  assert.ok((await page.locator("#screenTitle").textContent()).trim(), "画面の名前が空");
  // 従業員を選ぶ前は、どの打刻ボタンも押せない
  assert.deepEqual(await page.evaluate(() =>
    ["clockInBtn", "breakStartBtn", "breakEndBtn", "clockOutBtn"].map((id) => document.getElementById(id).disabled)),
    [true, true, true, true]);

  // シフトパターンの値は文字として表示する
  const injected = await page.evaluate(() => {
    const v = "<i class=probe>x</i>";
    patterns = [{ id: "p1", name: v, startTime: v, endTime: v, color: v }];
    renderPatternGrid();
    return document.querySelectorAll(".probe").length;
  });
  assert.equal(injected, 0);
  console.log("smoke ok");
} finally {
  await browser.close();
  server.close();
}
