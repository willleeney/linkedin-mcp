/**
 * Run this script to log in to LinkedIn interactively.
 * It opens a visible browser, lets you log in manually,
 * then saves the session for the MCP server to reuse.
 *
 * Usage: npm run auth
 */
import { chromium } from "playwright";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", ".linkedin-data");
const STORAGE_PATH = path.join(DATA_DIR, "storage-state.json");

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  console.log("Opening browser — please log in to LinkedIn...");

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });

  const page = await context.newPage();
  await page.goto("https://www.linkedin.com/login");

  // Wait for the user to land on the feed (means they logged in)
  console.log("Waiting for you to complete login...");
  await page.waitForURL("**/feed/**", { timeout: 300_000 });

  // Give a moment for cookies to settle
  await page.waitForTimeout(3000);

  await context.storageState({ path: STORAGE_PATH });
  console.log(`Session saved to ${STORAGE_PATH}`);

  await browser.close();
  console.log("Done! You can now start the MCP server.");
}

main().catch((err) => {
  console.error("Auth failed:", err);
  process.exit(1);
});
