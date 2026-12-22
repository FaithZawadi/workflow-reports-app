import fs from "fs";
import path from "path";

// Render one of the HTML document templates to an A4 PDF Buffer with headless
// Chromium. The templates live in public/doc-templates and are the single
// source of truth for the design; they read their data from window globals we
// inject here, then paginate themselves in the page before we print.
//
// Production (Alpine) uses the system Chromium from `apk add chromium`, pointed
// to by CHROMIUM_PATH (set in the Dockerfile). In dev / this container, the
// bundled Playwright browser is used when no path is given.

let _chromium;
async function getChromium() {
  if (_chromium) return _chromium;
  // Prefer the lightweight playwright-core (production); fall back to full
  // playwright where that's what's installed (local/dev container).
  // webpackIgnore keeps Next's bundler from trying to resolve these at build
  // time — `playwright` isn't a dependency (only `playwright-core` is), so a
  // static import of it fails the production build. Both are resolved by Node
  // at runtime instead.
  try {
    _chromium = (await import(/* webpackIgnore: true */ "playwright-core")).chromium;
  } catch {
    _chromium = (await import(/* webpackIgnore: true */ "playwright")).chromium;
  }
  return _chromium;
}

// Resolve a usable Chromium executable. Prefer an explicit env var WHEN it points
// to a file that exists; otherwise probe the common install locations across
// distros so the same build works on Alpine (chromium-browser), Debian/Ubuntu
// (chromium / google-chrome), snap, and Playwright's own bundled browser. Returns
// undefined when nothing is found, letting Playwright use its bundled browser.
function resolveChromiumPath() {
  const fromEnv = process.env.CHROMIUM_PATH || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const candidates = [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/lib/chromium/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/snap/bin/chromium",
    "/opt/pw-browsers/chromium",
  ];
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  return undefined; // fall back to Playwright's bundled browser
}

function readTemplate(name) {
  const candidates = [
    path.join(process.cwd(), "public", "doc-templates", `${name}.html`),
    path.join(process.cwd(), "src", "pdf", "templates", `${name}.html`),
  ];
  for (const c of candidates) {
    try { return fs.readFileSync(c, "utf8"); } catch { /* try next */ }
  }
  throw new Error(`Document template not found: ${name}`);
}

// data: a map of window-global name -> value, e.g.
//   { __QSL_ASSETS__: {...}, __QSL_ORG__: {...}, __QSL_DOCS__: [...] }
export async function renderHtmlPdf(name, data = {}) {
  let html = readTemplate(name);
  const inject =
    "<script>" +
    Object.entries(data)
      .map(([k, v]) => `window.${k}=${JSON.stringify(v)};`)
      .join("") +
    "</script>";
  // Inject before the template's own first <script> so the globals exist first.
  html = html.replace("<script>", inject + "<script>");

  const chromium = await getChromium();
  const execPath = resolveChromiumPath();
  let browser;
  try {
    browser = await chromium.launch({
      ...(execPath ? { executablePath: execPath } : {}),
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  } catch (e) {
    // Make the real cause obvious in the server logs instead of a bare 500.
    throw new Error(
      `Could not launch Chromium for PDF rendering (tried executablePath=${execPath || "<playwright bundled>"}; ` +
      `set CHROMIUM_PATH to the installed Chromium, or install one). Original: ${e.message}`
    );
  }
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    // Let the in-page paginator finish laying out before printing.
    await page.waitForTimeout(150);
    return await page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: "0", right: "0", bottom: "0", left: "0" },
    });
  } finally {
    await browser.close();
  }
}
