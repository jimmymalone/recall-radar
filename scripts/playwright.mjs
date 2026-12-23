// Load Playwright from the project (npm i -D playwright) or from a global install (NODE_PATH).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
export function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    console.error('Playwright not found. Install it with: npm i -D playwright && npx playwright install chromium');
    process.exit(2);
  }
}
