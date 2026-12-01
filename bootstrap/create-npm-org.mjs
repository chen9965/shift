import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 继续用同一个 user-data-dir，复用浏览器里已登录的 cookie
const ORG = 'shift-run';
const browser = await chromium.launchPersistentContext(
  'C:\\Users\\freedom\\AppData\\Local\\ms-playwright\\npm-session',
  { headless: false, viewport: { width: 1280, height: 900 } }
);
const page = browser.pages()[0] || await browser.newPage();

console.log('导航到 npm 组织创建页…');
await page.goto('https://www.npmjs.com/org/create');

// 如果未登录，会被重定向到 login —— 等用户手动登录
if (page.url().includes('/login')) {
  console.log('需要先登录 npm —— 请在浏览器中手动完成注册/登录（最长 5 分钟）');
  await page.waitForURL(/www\.npmjs\.com\/org\/create/, { timeout: 300000 });
}
console.log('已进入 org 创建页:', page.url());

// 填写 org 名称
const nameInput = page.locator('input[name="name"], input#org-name, input[placeholder*="Organization"]').first();
await nameInput.fill(ORG);
console.log('org 名称已填入:', ORG);

// 选 Free plan
const unlimitedRadio = page.locator('input[type=radio][value="unlimited-private"], label:has-text("Unlimited public packages")').first();
if (await unlimitedRadio.count()) {
  await unlimitedRadio.check({ timeout: 5000 });
  console.log('已选择 Free plan');
}

// 提交
console.log('点击 "Create Organization"…');
const submit = page.locator('button[type=submit]:has-text("Create")').first();
await submit.click({ timeout: 10000 });

// 等待跳转到 org 页面
try {
  await page.waitForURL(new RegExp(`npmjs\\.com/(org/${ORG}|~/${ORG})`), { timeout: 120000 });
  console.log('✓ org 创建完成！URL:', page.url());
} catch {
  console.log('等待跳转超时，当前 URL:', page.url());
  console.log('可能需要手动完成（例如验证/确认按钮），浏览器保持打开。');
}

await page.waitForTimeout(2000);
console.log('DONE');
await browser.close();
