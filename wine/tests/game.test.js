// ゲーム要素: 推理、宝箱のレア度、ポイント、ランクアップ、演出オフ
const { openAt, check, overflow, shot } = require('./lib');
module.exports = async (browser, base) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  let p = await openAt(browser, base, '2026-12-14T09:00', { ctx });
  const opts = await p.locator('[data-act=guess]').allTextContents();
  check('月曜は3択の推理', opts.length === 3, opts);
  check('月曜の的中は +50', (await p.locator('.quiz .q').textContent()).includes('+50'));
  // 答え(ぶどう)は水曜の手がかりで分かる
  const wed = await openAt(browser, base, '2026-12-16T09:00', { ctx });
  const ans = (await wed.locator('.clues li.open').nth(2).textContent()).match(/「(.+)」/)[1];
  await wed.close();
  check('正解が選択肢に入っている', opts.includes(ans), { ans, opts });
  await p.reload(); await p.waitForTimeout(300);
  await p.click(`[data-act=guess][data-v="${ans}"]`); await p.waitForTimeout(200);
  check('推理を記録', (await p.locator('.quiz').textContent()).includes(ans));
  p = await openAt(browser, base, '2026-12-16T09:00', { ctx });
  check('水曜は手がかりとの一致を表示', (await p.locator('.quiz').textContent()).includes('一致'));

  p = await openAt(browser, base, '2026-12-17T09:00', { ctx });
  check('宝箱に推理の答え合わせの案内', (await p.locator('.chest').textContent()).includes(ans));
  await p.click('[data-act=open]'); await p.waitForTimeout(400);
  check('開けると「+60 pt」(開封+10、的中+50)', (await p.locator('.xppop').textContent().catch(() => '')).includes('+60'));
  check('推理的中を表示', await p.locator('.hero .guess.ok').count() === 1);
  await p.waitForTimeout(1200);
  check('答え合わせのお知らせ', (await p.locator('#toast').textContent()).includes('推理的中'));
  await p.click('[data-act=buy]'); await p.waitForTimeout(1300);
  check('ランクアップ画面', (await p.locator('.lvup-card').textContent().catch(() => '')).includes('Lv.2'));
  await shot(p, 'game-rankup');
  await p.locator('.lvup').click().catch(() => {});
  await p.waitForTimeout(400);
  await p.click('#rank'); await p.waitForTimeout(200);
  check('ヘッダーのランクからコレクションへ', (await p.locator('.tabs button.on').textContent()).includes('コレクション'));
  check('ランクのカード', (await p.locator('.rankcard').textContent()).includes('Lv.2'));

  // 秘宝は金の宝箱
  p = await openAt(browser, base, '2026-12-24T09:00', { ctx, init: () => {
    if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    const S = JSON.parse(localStorage.getItem('friday-sommelier.v1')); S.weeks['2026-12-24'] = { skipped: [], status: 'pending', chosen: 'veuve-yellow' }; S.settings.max = 10000;
    localStorage.setItem('friday-sommelier.v1', JSON.stringify(S)); } });
  check('秘宝は金の宝箱', await p.locator('.chest-gold').count() === 1 && await p.locator('.chest .spark').count() === 5);
  await p.click('[data-act=open]'); await p.waitForTimeout(500);
  check('金の宝箱を開けると紙吹雪', await p.locator('.confetti i').count() > 0);

  await p.click('.tabs [data-tab=settings]'); await p.click('[data-act=fx]'); await p.waitForTimeout(200);
  check('演出をオフにできる', (await p.locator('[data-act=fx]').textContent()).includes('オフ'));
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし', !p.errors.length, p.errors);
  await ctx.close();
};
