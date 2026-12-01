import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext();
const page = await context.newPage();

await page.goto('https://www.npmjs.com/signup');

console.log('浏览器已打开 npm 注册页面');
console.log('请手动完成注册（用户名/密码/邮箱验证）。');
console.log('如果你已有 npm 账号，请直接访问 https://www.npmjs.com/login 登录。');
console.log('完成注册/登录并收到邮箱验证后，回到终端告诉我你的 npm 用户名。');

// 轮询检测登录状态，最长 10 分钟
const deadline = Date.now() + 600000;
let loggedIn = false;
let username = null;

while (Date.now() < deadline) {
  try {
    await page.goto('https://www.npmjs.com/settings/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    const url = page.url();
    if (!url.includes('/login') && !url.includes('/signup')) {
      // settings 重定向即说明已登录
      loggedIn = true;
      // 从页面里抓用户名
      try {
        const el = await page.$('h1');
        if (el) username = (await el.textContent()).trim();
      } catch {}
      break;
    }
  } catch (e) {
    // 页面跳转/导航异常，忽略继续轮询
  }
  await page.waitForTimeout(5000);
}

if (loggedIn) {
  console.log('登录状态检测成功 ✅');
  console.log('当前 URL:', page.url());
  console.log('用户名(从 settings 页面抓取):', username || '(未抓到，请人工告知)');
} else {
  console.log('10 分钟内未检测到登录状态。浏览器保持打开，你可以手动继续。');
  console.log('当前 URL:', page.url());
}

// 不关闭浏览器，让用户继续操作
console.log('浏览器保持打开中…… 按 Ctrl+C 退出脚本并关闭浏览器。');
// 长时间挂起
await new Promise(() => {});
