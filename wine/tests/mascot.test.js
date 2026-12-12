// 相棒キャラ「ヴィノ」: ひとことカード、成長、ランクアップ画面
const { openAt, check, overflow, shot } = require('./lib');
module.exports = async (browser, base) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let p = await openAt(browser, base, '2026-12-14T09:00', { ctx });
  check('ヘッダーにヴィノとLv', await p.locator('#rank svg.mascot').count() === 1 && (await p.locator('#rank').textContent()).includes('Lv.1'));
  check('月曜は推理をすすめる', (await p.locator('.bubble').textContent()).includes('推理'));
  await shot(p, 'mascot-home');
  p = await openAt(browser, base, '2026-12-17T09:00', { ctx });
  check('木曜は宝箱を知らせる', (await p.locator('.bubble').textContent()).includes('宝箱'));
  await p.click('[data-act=open]'); await p.waitForTimeout(300);
  await p.click('[data-act=buy]'); await p.waitForTimeout(1500);
  check('ランクアップでヴィノが成長', (await p.locator('.lvup-card').textContent().catch(() => '')).includes('ヴィノが成長した'));
  await p.locator('.lvup').click().catch(() => {}); await p.waitForTimeout(400);
  check('手配後は次のランクまでを話す', (await p.locator('.bubble').textContent()).includes('pt'));
  await p.click('.mascotcard'); await p.waitForTimeout(200);
  check('カードからコレクションへ', (await p.locator('.tabs button.on').textContent()).includes('コレクション'));
  check('成長の9段階(未到達はシルエット)', await p.locator('.evo-step').count() === 9 && await p.locator('.evo-step.yet').count() === 7);
  const sizes = await p.locator('.evo-step svg').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
  check('成長の絵が同じ大きさ', new Set(sizes).size === 1, sizes);
  await shot(p, 'mascot-rank');
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし', !p.errors.length, p.errors);
  await ctx.close();
};
