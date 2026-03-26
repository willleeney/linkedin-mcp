import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", ".linkedin-data");
const STORAGE_PATH = path.join(DATA_DIR, "storage-state.json");

export class BrowserManager {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;

  async launch(): Promise<BrowserContext> {
    if (this.context) return this.context;

    fs.mkdirSync(DATA_DIR, { recursive: true });

    this.browser = await chromium.launch({ headless: true });

    const hasState = fs.existsSync(STORAGE_PATH);
    this.context = await this.browser.newContext({
      ...(hasState ? { storageState: STORAGE_PATH } : {}),
      viewport: { width: 1280, height: 900 },
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });

    return this.context;
  }

  async newPage(): Promise<Page> {
    const ctx = await this.launch();
    const page = await ctx.newPage();
    // slow down actions to look human
    page.setDefaultTimeout(30_000);
    return page;
  }

  async saveState(): Promise<void> {
    if (this.context) {
      await this.context.storageState({ path: STORAGE_PATH });
    }
  }

  async close(): Promise<void> {
    await this.saveState();
    await this.context?.close();
    await this.browser?.close();
    this.context = null;
    this.browser = null;
  }

  hasStoredAuth(): boolean {
    return fs.existsSync(STORAGE_PATH);
  }
}

export const browserManager = new BrowserManager();
