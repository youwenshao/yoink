import fs from 'node:fs';
import { chromium, type Browser, type CDPSession, type Page } from 'playwright-core';

export interface BrowserLaunchOptions {
  executablePath?: string;
  headless?: boolean;
}

const CANDIDATE_CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];

export function resolveChromeExecutable(explicitPath?: string): string | undefined {
  if (explicitPath && fs.existsSync(explicitPath)) {
    return explicitPath;
  }
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }
  for (const candidate of CANDIDATE_CHROME_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export async function launchCaptureBrowser(options: BrowserLaunchOptions = {}): Promise<Browser> {
  const executablePath = resolveChromeExecutable(options.executablePath);
  return chromium.launch({
    executablePath,
    headless: options.headless ?? true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--force-color-profile=srgb',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--font-render-hinting=none',
      '--disable-font-subpixel-positioning',
    ],
  });
}

export async function createCDPSession(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}
