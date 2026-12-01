import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();
await page.goto('https://www.npmjs.com/');
await page.waitForTimeout(2000);

const hasAvatar = await page.evaluate(() => {
  const img = document.querySelector('header img[alt*="avatar"], header img[alt*="Avatar"], header img[src*="gravatar"], header [data-testid*="avatar"]');
  const signin = document.querySelector('a[href*="/login"], a[href*="/signup"]');
  return { avatar: !!img, signinLink: !!signin };
});
console.log('avatar:', hasAvatar.avatar, 'signin-link:', hasAvatar.signinLink);

await page.goto('https://www.npmjs.com/settings/');
await page.waitForTimeout(3000);
console.log('settings url:', page.url());

const text = await page.evaluate(() => document.body.innerText.slice(0, 400));
console.log('--- page text head ---');
console.log(text);

await browser.close();
