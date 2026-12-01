import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: false, args: ['--start-maximized'] });
const context = await browser.newContext({ viewport: null });
const page = await context.newPage();

// 打开 npm 注册页
await page.goto('https://www.npmjs.com/signup');
console.log('✓ npm signup page opened');
console.log('→ 请完成 npm 注册（用户名/邮箱/密码）');
console.log('→ 注册完登录后，去头像 → Add Organization → 填 shift-run → Free');
console.log('');
console.log('这个浏览器不会关闭。完成 npm 部分后，在同一个浏览器的地址栏输入：');
console.log('https://github.com/organizations/plan');
console.log('→ 选 Free → org name: shift-run → Create');
console.log('');
console.log('全部完成后，告诉我"做完了"');

// 不自动关闭，保持 10 分钟
await page.waitForTimeout(600000);
await browser.close();
