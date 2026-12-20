'use strict';

const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const ENV_FILE = path.join(__dirname, '..', '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const BROWSERLESS_ENDPOINT = 'wss://production-sfo.browserless.io';
const TARGET_URL = 'https://example.com/';

function redact(message, token) {
  let text = String(message);
  if (!token) return text;
  for (const value of [token, encodeURIComponent(token)]) {
    text = text.split(value).join('[redacted]');
  }
  return text;
}

async function run() {
  const token = String(process.env.BROWSERLESS_TOKEN || '').trim();
  if (!token) {
    throw new Error('BROWSERLESS_TOKEN is not set. Add it to .env or export it before running.');
  }

  const endpoint = `${BROWSERLESS_ENDPOINT}?token=${encodeURIComponent(token)}`;
  let browser;
  try {
    browser = await puppeteer.connect({ browserWSEndpoint: endpoint });
    const page = await browser.newPage();
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const title = await page.title();
    console.log(`Browserless connected. Page title: ${title}`);
    return title;
  } catch (err) {
    throw new Error(redact(err && err.message ? err.message : err, token));
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

if (require.main === module) {
  run().catch((err) => {
    const token = String(process.env.BROWSERLESS_TOKEN || '').trim();
    console.error(`Browserless check failed: ${redact(err && err.message ? err.message : err, token)}`);
    process.exitCode = 1;
  });
}

module.exports = { run, redact, BROWSERLESS_ENDPOINT, TARGET_URL };
