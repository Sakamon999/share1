// テスト共通: 小さな静的サーバー、日時指定でのページ表示、判定の記録
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };

function startServer() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(buf);
    });
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

const results = [];
let current = '';
function check(name, cond, detail = '') {
  results.push({ suite: current, name, ok: !!cond, detail });
  console.log(`  ${cond ? '✓' : '✗'} ${name}${!cond && detail !== '' ? `  → ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}

// 新しいブラウザ環境(保存データは空)で、指定した日時の画面を開く
async function openAt(browser, base, now, { viewport = { width: 390, height: 844 }, init, colorScheme, ctx } = {}) {
  const context = ctx || await browser.newContext({ viewport, colorScheme, acceptDownloads: true });
  await context.route('**/api.open-meteo.com/**', r => r.abort()); // 天気で結果が変わらないようにする
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(`${now}: ${e.message}`));
  if (init) await page.addInitScript(init);
  await page.goto(`${base}?now=${now}`);
  await page.waitForTimeout(400);
  return page;
}
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = (page, name) => { fs.mkdirSync(OUT, { recursive: true }); return page.screenshot({ path: path.join(OUT, name + '.png') }); };
const setSuite = name => { current = name; console.log(`\n■ ${name}`); };

module.exports = { startServer, openAt, check, overflow, shot, setSuite, results, ROOT };
