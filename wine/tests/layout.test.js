// 画面幅とダークモードで、すべてのタブがはみ出さずに表示できるか
const { openAt, check, overflow, shot } = require('./lib');
module.exports = async (browser, base) => {
  for (const [w, scheme] of [[320, 'light'], [390, 'dark'], [1100, 'light']]) {
    const p = await openAt(browser, base, '2026-12-17T09:00', { viewport: { width: w, height: 800 }, colorScheme: scheme });
    await p.click('[data-act=open]'); await p.waitForTimeout(200);
    const bad = [];
    for (const tab of ['home', 'notes', 'book', 'settings']) {
      await p.click(`.tabs [data-tab=${tab}]`); await p.waitForTimeout(150);
      if (await overflow(p) > 0) bad.push(tab);
    }
    await shot(p, `layout-${w}-${scheme}`);
    check(`幅${w}px・${scheme === 'dark' ? 'ダーク' : 'ライト'}で全タブはみ出しなし`, !bad.length, bad);
    check(`幅${w}px・エラーなし`, !p.errors.length, p.errors);
  }
};
