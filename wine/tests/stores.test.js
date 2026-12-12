// いつものお店: 登録、重複、あった/なかった、図鑑の表示、削除
const { openAt, check, overflow } = require('./lib');
module.exports = async (browser, base) => {
  const p = await openAt(browser, base, '2026-12-03T09:00');
  await p.click('[data-act=open]'); await p.waitForTimeout(100);
  check('未登録なら登録の案内', await p.locator('button.linkbtn', { hasText: 'お店を登録する' }).count() === 1);
  await p.click('[data-tab=settings]');
  await p.click('[data-act=storechain][data-v=カルディ]');
  check('チェーン名を入力欄に入れる', (await p.inputValue('#storeName')) === 'カルディ ');
  await p.type('#storeName', 'テスト1号店'); await p.click('[data-act=storeadd]');
  await p.fill('#storeName', '成城石井 テスト店'); await p.press('#storeName', 'Enter');
  await p.fill('#storeName', '成城石井 テスト店'); await p.click('[data-act=storeadd]');
  check('同じ店は二重に登録しない', (await p.locator('#toast').textContent()).includes('すでに'));
  check('2店が登録される', await p.locator('[data-act=storedel]').count() === 2);

  await p.click('[data-tab=home]');
  check('今週の1本にお店の行が出る', await p.locator('.storerow').count() === 2);
  await p.click('.storerow >> nth=0 >> [data-ok="1"]');
  check('「あった」を記録', (await p.locator('.storerow').first().locator('.small').textContent()).includes('あった'));
  check('理由に「いつものお店」', (await p.locator('.why li').allTextContents()).some(x => x.includes('いつものお店')));
  await p.click('.storerow >> nth=0 >> [data-ok="1"]');
  check('もう一度押すと取り消し', (await p.locator('.storerow').first().locator('.small').textContent()).includes('未確認'));
  const before = await p.locator('.hero h2').first().textContent();
  await p.click('.storerow >> nth=1 >> [data-ok="0"]');
  check('「なかった」で記録される', (await p.locator('#toast').textContent()).includes('記録しました'), before);
  await p.click('.storerow >> nth=0 >> [data-ok="1"]');
  await p.click('[data-tab=book]');
  check('図鑑に「…にあった」', (await p.locator('.row .status-ok').allTextContents()).some(t => t.includes('にあった')));

  await p.click('[data-tab=settings]');
  await p.click('[data-act=storedel] >> nth=0'); await p.click('[data-no]');
  check('削除はやめられる', await p.locator('[data-act=storedel]').count() === 2);
  await p.click('[data-act=storedel] >> nth=0'); await p.click('[data-yes]');
  check('確認して削除', await p.locator('[data-act=storedel]').count() === 1);
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし', !p.errors.length, p.errors);
};
