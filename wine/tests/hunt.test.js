// 宝探し: 手がかり、宝箱、レア度、発見と称号、コレクション、図鑑
const { openAt, check, overflow, shot } = require('./lib');
module.exports = async (browser, base) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const errs = [];
  const open = async now => { const p = await openAt(browser, base, now, { ctx }); p.on('pageerror', e => errs.push(e.message)); return p; };

  let p = await open('2026-12-07T09:00');
  check('月曜は手がかりが1つ', await p.locator('.clues li.open').count() === 1);
  p = await open('2026-12-09T09:00');
  check('水曜は手がかりが3つ', await p.locator('.clues li.open').count() === 3);

  p = await open('2026-12-10T07:30');
  check('木曜は宝箱が届く', await p.locator('.chest').count() === 1 && await p.locator('.hero').count() === 0);
  await shot(p, 'hunt-chest');
  await p.click('[data-act=open]'); await p.waitForTimeout(300);
  check('開けると今週の1本が現れる', await p.locator('.hero.unveil').count() === 1);
  check('レア度を表示', (await p.locator('.rar-line').textContent()).includes('◆'));
  await p.click('[data-act=buy]'); await p.waitForTimeout(200);
  check('手配すると発見のお知らせ', (await p.locator('#toast').textContent()).includes('新しい宝物を発見'));
  await p.waitForTimeout(2800);
  check('称号「最初の宝物」を獲得', (await p.locator('#toast').textContent()).includes('最初の宝物'));
  await p.locator('.lvup').click().catch(() => {});
  await p.reload(); await p.waitForTimeout(300);
  check('再読み込みで宝箱は出ない', await p.locator('.chest').count() === 0 && await p.locator('.hero').count() === 1);

  await p.click('[data-tab=notes]');
  check('コレクションに 1 / 47', (await p.locator('.card h2').allTextContents()).some(t => t.includes('1 / 47')));
  check('称号の一覧に獲得済み', (await p.locator('.badge2.got b').allTextContents()).some(t => t.includes('最初の宝物')));
  await p.click('[data-tab=book]');
  check('図鑑に発見済み', await p.locator('text=💎 発見済み').count() === 1);
  check('図鑑の全47本にレア度', await p.locator('.row .rar').count() === 47);

  p = await open('2026-12-14T09:00');
  await p.click('[data-act=peek]'); await p.waitForTimeout(200);
  check('待ちきれないときは先に開けられる', await p.locator('.hero').count() === 1 && await p.locator('.chest').count() === 0);
  check('タブ名はコレクション', (await p.locator('[data-tab=notes]').textContent()).includes('コレクション'));
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし', !errs.length, errs);
  await ctx.close();
};
