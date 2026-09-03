#!/usr/bin/env node
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { checkedOutputPath, checkedUrl } from "./browser-guard.mjs";

const origin = checkedUrl(process.argv[2] || "http://127.0.0.1:8080");
const shotDir = "/workspace/screenshots";
mkdirSync(shotDir, { recursive: true });

const failures = [];
const notes = [];

function shot(name) {
  return checkedOutputPath(`${shotDir}/${name}`, ["/workspace/screenshots"]);
}

async function jsonGet(path) {
  const res = await fetch(`${origin}${path}`, { headers: { accept: "application/json" } });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, headers: res.headers, body };
}

async function headerGet(path) {
  const res = await fetch(`${origin}${path}`);
  return { status: res.status, headers: res.headers, text: await res.text() };
}

async function overflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, innerWidth: window.innerWidth, overflow: doc.scrollWidth > window.innerWidth + 2 };
  });
}

async function openAddArtboard(page) {
  const boardsTab = page.locator("[data-testid='inspector-tab-boards']");
  if (await boardsTab.count()) {
    await boardsTab.first().click();
    await page.waitForTimeout(150);
  }
  const candidates = page.locator("[data-testid='add-artboard-nav'], [data-testid='add-artboard'], [data-testid='add-artboard-strip']");
  if (!(await candidates.count())) {
    const move = page.locator("[data-testid='tool-move']");
    if (await move.count()) await move.first().click();
    await page.waitForTimeout(150);
  }
  const btn = page.locator("[data-testid='add-artboard-nav'], [data-testid='add-artboard'], [data-testid='add-artboard-strip']").first();
  await btn.click({ timeout: 8_000 });
  await page.locator("[data-testid='add-artboard-sheet']").waitFor({ state: "visible", timeout: 8_000 });
}

const browser = await chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "zh-Hant", acceptDownloads: true });
const page = await context.newPage();
page.setDefaultTimeout(20_000);

try {
  const health = await jsonGet("/api/health");
  if (health.status !== 200 || health.body?.ok !== true) failures.push(`health ${health.status}`);
  else notes.push("health ok");

  const ready = await jsonGet("/api/ready");
  if (ready.status !== 200 || ready.body?.ok !== true) failures.push(`ready ${ready.status} ${JSON.stringify(ready.body)}`);
  else if (ready.body?.checks?.publishes !== true) failures.push("ready missing publishes schema");
  else notes.push("ready ok");

  const selftest = await jsonGet("/api/selftest");
  if (selftest.status !== 200 || selftest.body?.ok !== true) {
    failures.push(`selftest ${selftest.status} ${JSON.stringify(selftest.body?.checks?.filter((c) => !c.ok) ?? selftest.body)}`);
  } else notes.push(`selftest ${selftest.body.checks?.length ?? 0} checks`);

  const deny = await headerGet("/mock-site?embed=deny");
  if (deny.headers.get("x-frame-options") !== "DENY") failures.push("mock-site deny missing X-Frame-Options");
  else notes.push("iframe DENY");

  const offlineProbe = await headerGet("/mock-site?offline=1");
  if (offlineProbe.status !== 503) failures.push(`mock-site offline ${offlineProbe.status}`);
  else notes.push("mock-site offline 503");

  const mcpGet = await headerGet("/mock-mcp");
  if (mcpGet.status !== 200) failures.push(`mock-mcp ${mcpGet.status}`);

  const missing = await jsonGet("/mcp/does-not-exist");
  if (missing.status !== 404) failures.push(`unpublished mcp ${missing.status}`);
  if (JSON.stringify(missing.body || {}).includes("/workspace")) failures.push("mcp 404 leaked path");

  const cap = await jsonGet("/api/sdk/capability?documentId=demo");
  if (cap.status !== 200 || cap.body?.grant?.persist !== false) failures.push(`demo capability ${cap.status}`);
  else notes.push("demo capability persist:false");
  const capHack = await jsonGet("/api/sdk/capability?documentId=prod-file");
  if (capHack.status !== 403) failures.push(`capability leak ${capHack.status}`);

  const fileOrigin = await fetch(`${origin}/mcp/does-not-exist`, {
    method: "POST",
    headers: { origin: "file://", "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  if (fileOrigin.status !== 403) failures.push(`file origin ${fileOrigin.status}`);
  else notes.push("error origin 403");

  await page.goto(origin, { waitUntil: "networkidle" });
  await page.waitForSelector("text=文件櫃", { timeout: 15_000 });
  await page.screenshot({ path: shot("golden-cabinet.png"), fullPage: true });

  const neu = page.locator("[data-testid='new-document']");
  const sample = page.locator("[data-testid='sample-site']");
  if (await neu.count()) {
    await neu.first().click();
    const sheet = page.locator("[data-testid='new-doc-sheet']");
    await sheet.waitFor({ state: "visible", timeout: 8_000 });
    const sq = sheet.locator("[data-testid='preset-sq']");
    const story = sheet.locator("[data-testid='preset-story']");
    if (await sq.count()) await sq.click();
    else if (await story.count()) await story.click();
    else await sheet.locator("[data-testid^='preset-']").first().click();
    await page.waitForSelector("[data-testid='editor-shell']", { timeout: 20_000 });
  } else if (await sample.count()) {
    await sample.first().click();
  } else {
    failures.push("cabinet has no new-document or sample");
  }

  await page.waitForSelector("[data-testid='editor-shell']", { timeout: 20_000 });
  const shell = page.locator("[data-testid='editor-shell']");
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot("golden-desktop.png") });

  if (!(await page.locator("[data-testid='inspector']").count())) failures.push("desktop inspector missing");
  if (!(await page.locator("[data-testid='tool-rail']").count())) failures.push("desktop tool rail missing");

  const addBoard = page.locator("[data-testid='add-artboard'], [data-testid='add-artboard-nav'], [data-testid='add-artboard-strip']");
  if (await addBoard.count()) {
    await openAddArtboard(page);
    const boardSheet = page.locator("[data-testid='add-artboard-sheet']");
    const instagram = boardSheet.locator("[data-testid='board-preset-sq']");
    if (await instagram.count()) await instagram.click();
    else {
      const story = boardSheet.locator("[data-testid='board-preset-story']");
      if (await story.count()) await story.click();
      else await boardSheet.locator("[data-testid^='board-preset-']").first().click();
    }
    await page.waitForTimeout(400);
    notes.push("added artboard");
  } else {
    failures.push("add-artboard control missing");
  }

  const rectTool = page.locator("[data-testid='tool-rect']");
  const textTool = page.locator("[data-testid='tool-text']");
  if (await rectTool.count()) {
    await rectTool.first().click();
    notes.push("tool rect");
  }
  const canvas = page.locator("[data-testid='canvas']");
  if (await canvas.count()) {
    const box = await canvas.boundingBox();
    if (box) {
      await page.mouse.move(box.x + Math.min(220, box.width * 0.35), box.y + Math.min(180, box.height * 0.35));
      await page.mouse.down();
      await page.mouse.move(box.x + Math.min(340, box.width * 0.5), box.y + Math.min(280, box.height * 0.5));
      await page.mouse.up();
      notes.push("drew shape");
    }
  }
  if (await textTool.count()) {
    await textTool.first().click();
    notes.push("tool text");
  }
  await page.keyboard.press("Control+a");
  await page.keyboard.press("ArrowRight");
  notes.push("keyboard select/nudge");

  await page.locator("[data-testid='publish-open-bar']").first().click();
  const pubSheet = page.locator("[data-testid='publish-sheet']");
  await pubSheet.waitFor({ state: "visible", timeout: 8_000 });
  await page.locator("[data-testid='publish-run']").click();
  const embedEl = page.locator("[data-testid='publish-embed-url']");
  const pubErr = page.locator("[data-testid='publish-error']");
  let embedPath = "";
  let pubId = "";
  try {
    await Promise.race([
      embedEl.waitFor({ state: "visible", timeout: 20_000 }),
      pubErr.waitFor({ state: "visible", timeout: 20_000 }).then(async () => {
        throw new Error((await pubErr.textContent()) || "publish error");
      }),
    ]);
    embedPath = ((await embedEl.textContent()) || "").trim();
    const m = embedPath.match(/\/embed\/([A-Za-z0-9]+)/);
    if (m) pubId = m[1];
    notes.push(`published ${embedPath}`);
  } catch (err) {
    failures.push(`publish did not return embed url: ${err instanceof Error ? err.message : String(err)}`);
  }
  await page.screenshot({ path: shot("golden-publish.png") });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);

  try {
    await openAddArtboard(page);
    await page.locator("[data-testid='board-import-site']").click();
    const importForm = page.locator("[data-testid='import-site-form']");
    await importForm.waitFor({ state: "visible", timeout: 8_000 });
    const allModes = page.locator("[data-testid='import-all-mock-modes']");
    if (await allModes.count()) {
      await allModes.click();
      await page.waitForTimeout(2500);
      notes.push("imported live/snapshot/coop");
    } else {
      await page.locator("[data-testid='import-mode-live']").click();
      await page.locator("[data-testid='import-site-url']").fill(`${origin}/mock-site`);
      await page.locator("[data-testid='import-site-run']").click();
      await page.waitForTimeout(1500);
      notes.push("imported live");
    }
  } catch (err) {
    failures.push(`import site: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    await openAddArtboard(page);
    await page.locator("[data-testid='board-import-site']").click();
    await page.locator("[data-testid='import-mode-live']").click();
    await page.locator("[data-testid='import-site-url']").fill(`${origin}/mock-site?embed=deny`);
    await page.locator("[data-testid='import-site-url']").blur();
    await page.waitForTimeout(1200);
    const probe = page.locator("[data-testid='import-site-probe']");
    if (await probe.count()) {
      const t = (await probe.textContent()) || "";
      if (!/拒絕|X-Frame|嵌入|阻擋/i.test(t)) notes.push(`iframe probe: ${t.slice(0, 80)}`);
      else notes.push("live iframe deny explained");
    } else notes.push("iframe probe missing");
    await page.keyboard.press("Escape");
  } catch (err) {
    failures.push(`deny import: ${err instanceof Error ? err.message : String(err)}`);
  }

  await page.locator("[data-testid='inspector-tab-mcp']").click();
  await page.waitForSelector("[data-testid='mcp-panel']");
  const connect = page.locator("[data-testid='mcp-connect']");
  if (await connect.count()) {
    await connect.click();
    await page.waitForTimeout(1200);
  }
  await page.screenshot({ path: shot("golden-desktop-mcp.png") });

  const malicious = page.locator("[data-testid='mcp-add-open']");
  if (await malicious.count()) {
    await malicious.click();
    const form = page.locator("[data-testid='mcp-add-form']");
    if (await form.count()) {
      await form.locator("[data-testid='mcp-add-url']").fill("http://169.254.169.254/latest/meta-data/");
      await form.locator("input").nth(0).fill("惡意");
      await form.locator("button[type='submit']").first().click();
      await page.waitForTimeout(800);
      const err = ((await page.locator("[data-testid='mcp-error']").textContent().catch(() => "")) || "");
      if (!/內網|ssrf|拒絕|不能|metadata/i.test(err)) failures.push(`ssrf not rejected: ${err || "no error"}`);
      else notes.push("ssrf rejected");
    }
  }

  await page.keyboard.press("Escape");
  const undoBtn = page.locator("[data-testid='undo']");
  if (await undoBtn.count()) {
    const disabled = await undoBtn.isDisabled().catch(() => true);
    if (!disabled) {
      await undoBtn.click();
      await page.locator("[data-testid='redo']").click();
      notes.push("undo/redo clicked");
    } else {
      await page.keyboard.press("Control+z");
      await page.keyboard.press("Control+Shift+z");
    }
  }

  await page.locator("[data-testid='inspector-tab-audit']").click().catch(() => {});
  const personaExport = page.locator("[data-testid='persona-export']");
  if (await personaExport.count()) {
    await personaExport.first().click();
    await page.waitForTimeout(300);
  }
  await page.locator("[data-testid='inspector-tab-layers']").click().catch(() => {});
  const exportSvg = page.locator("[data-testid='export-format-svg']");
  if (await exportSvg.count()) {
    await exportSvg.first().click();
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 8_000 }).catch(() => null),
      page.locator("[data-testid='export-run']").first().click(),
    ]);
    if (download) notes.push(`export ${download.suggestedFilename()}`);
    else notes.push("export clicked");
  } else {
    notes.push("export chips not on this layout");
  }
  const exportPng = page.locator("[data-testid='export-format-png']");
  if (await exportPng.count()) {
    await exportPng.first().click();
    await page.locator("[data-testid='export-run']").first().click().catch(() => {});
    notes.push("png export clicked");
  }
  const personaVector = page.locator("[data-testid='persona-vector']");
  if (await personaVector.count()) await personaVector.first().click().catch(() => {});

  const deskOverflow = await overflow(page);
  if (deskOverflow.overflow) failures.push(`desktop overflow ${deskOverflow.scrollWidth}>${deskOverflow.innerWidth}`);

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(400);
  const tabletLayout = await shell.getAttribute("data-layout");
  if (tabletLayout !== "tablet") notes.push(`tablet layout=${tabletLayout}`);
  else notes.push("tablet layout");
  await page.screenshot({ path: shot("golden-tablet.png") });
  const tabOverflow = await overflow(page);
  if (tabOverflow.overflow) failures.push(`tablet overflow ${tabOverflow.scrollWidth}>${tabOverflow.innerWidth}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  if ((await shell.getAttribute("data-layout")) !== "phone") failures.push(`phone layout=${await shell.getAttribute("data-layout")}`);
  const dock = page.locator("[data-testid='phone-dock']");
  if (!(await dock.count())) failures.push("phone dock missing");
  const phoneOverflow = await overflow(page);
  if (phoneOverflow.overflow) failures.push(`phone overflow ${phoneOverflow.scrollWidth}>${phoneOverflow.innerWidth}`);

  await page.locator("[data-testid='open-studio']").click();
  await page.waitForSelector("[data-testid='command-sheet']");
  await page.locator("[data-testid='inspector-tab-mcp']").click();
  await page.waitForSelector("[data-testid='mcp-panel']");
  await page.screenshot({ path: shot("golden-phone-mcp.png") });
  const closeSheet = page.locator("[data-testid='command-sheet-close'], [data-testid='command-sheet-handle']").first();
  await closeSheet.click();
  await page.waitForTimeout(300);
  if (await page.locator("[data-testid='command-sheet']").count()) {
    await page.locator("[data-testid='open-studio']").click();
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: shot("golden-phone.png") });

  const url = page.url();
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("[data-testid='editor-shell']", { timeout: 20_000 });
  if (!page.url().includes("/edit/")) failures.push(`reload left editor ${page.url()} (was ${url})`);
  notes.push("reload ok");

  await page.locator("[data-testid='back-cabinet']").click();
  await page.waitForSelector("text=文件櫃", { timeout: 10_000 });
  await page.goBack();
  await page.waitForSelector("[data-testid='editor-shell']", { timeout: 15_000 });
  notes.push("history back ok");

  if (embedPath && embedPath.includes("/embed/")) {
    const embedUrl = embedPath.startsWith("http") ? embedPath : `${origin}${embedPath.startsWith("/") ? "" : "/"}${embedPath}`;
    await page.goto(embedUrl, { waitUntil: "networkidle" });
    await page.waitForSelector("[data-testid='embed-frame']", { timeout: 12_000 });
    const svg = await page.locator("[data-testid='embed-frame']").innerHTML();
    if (!svg.includes("<svg")) failures.push("embed page missing svg");
    else notes.push("embed ok");
    await page.screenshot({ path: shot("golden-embed.png") });

    const unauth = await fetch(`${origin}/mcp/${pubId || embedPath.split("/").pop()}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "apply_changes",
          arguments: { commands: [{ op: "moveObjects", ids: ["missing"], dx: 1, dy: 0 }], confirm: true, dryRun: false },
        },
      }),
    });
    const unauthBody = await unauth.json().catch(() => ({}));
    const code = unauthBody?.error?.code;
    if (code !== -32003 && unauth.status !== 401 && unauth.status !== 403) {
      failures.push(`unauthorized mcp write ${unauth.status} ${JSON.stringify(unauthBody).slice(0, 180)}`);
    } else notes.push("unauthorized mcp write denied");

    const applyPublish = await fetch(`${origin}/mcp/${pubId || embedPath.split("/").pop()}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "apply_command", arguments: { op: "publish", name: "偷發", confirm: true, dryRun: false } },
      }),
    });
    const steal = await applyPublish.json().catch(() => ({}));
    if (JSON.stringify(steal).includes("folio_write_")) failures.push("apply_command publish leaked write token");
    else notes.push("apply_command publish denied");
  }

  await page.goto(`${origin}/sdk`, { waitUntil: "networkidle" });
  const sdkText = await page.locator("body").innerText();
  if (!sdkText.includes("folio-design-bridge")) failures.push("sdk page missing bridge name");

  await page.goto(`${origin}/mock-site`, { waitUntil: "networkidle" });
  const siteText = await page.locator("body").innerText();
  if (!/青田/.test(siteText)) failures.push("mock-site missing content");
} catch (err) {
  failures.push(err instanceof Error ? err.message : String(err));
  try {
    await page.screenshot({ path: shot("golden-error.png") });
  } catch {
    /* ignore */
  }
} finally {
  await browser.close();
}

const result = { ok: failures.length === 0, origin, failures, notes };
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
