// 棚の写真から代わりを探す(claude.ai 版は Claude の応答をまねて確認)と、棚で見つけたワインの記録
const path = require('path');
const { openAt, check, overflow, shot, ROOT } = require('./lib');
const PHOTO = path.join(ROOT, 'hero.jpg'); // テスト用の写真(リポジトリ同梱)

// claude.ai の中で動いているように見せ、写真を受け取ったら決まった答えを返す
const mockClaude = () => {
  const sample = async () => ({ text: '' });
  sample.limits = async () => ({ images: { maxCount: 5, maxInputBytes: 2e7, mediaTypes: ['image/jpeg', 'image/png'] } });
  sample.json = async (input, o) => {
    window.__prompt = input; window.__imgs = o.images.length;
    await new Promise(r => setTimeout(r, 200));
    return { seen: '赤ワインが中心の棚です', picks: [
      { name: 'テスト・カベルネ', price: '税込1,428円', where: '上段右', why: 'コクのある赤で肉料理に合う', tip: '16〜18℃で', box: [0.3, 0.1, 0.5, 0.9] },
      { name: 'テスト・ロッソ', price: '税込878円', where: '上段中央', why: 'イタリアの赤' }] };
  };
  window.claude = { use: async n => (n === 'sample' ? sample : null) };
};

module.exports = async (browser, base) => {
  // ホーム画面版: 依頼文をコピーして Claude を開く
  let p = await openAt(browser, base, '2026-12-04T11:00');
  await p.click('[data-act=open]'); await p.waitForTimeout(200);
  await p.click('[data-act=shelf]'); await p.waitForTimeout(200);
  check('ホーム画面版は Claude へ引き継ぐ案内', (await p.locator('#dlg h2').textContent()).includes('棚の写真') && (await p.locator('#dlg a[data-copy]').getAttribute('href')) === 'https://claude.ai/new');
  check('エラーなし(ホーム画面版)', !p.errors.length, p.errors);

  // claude.ai 版: 写真を Claude に見せて候補を出す
  p = await openAt(browser, base, '2026-12-04T11:00', { init: mockClaude });
  if (await p.locator('[data-act=open]').count()) await p.click('[data-act=open]');
  await p.waitForTimeout(200);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-act=shelf]')]);
  await fc.setFiles(PHOTO);
  await p.waitForTimeout(80);
  check('考えている間の表示', (await p.locator('#dlg h2').textContent()).includes('探しています'));
  await p.waitForTimeout(600);
  check('候補を表示', (await p.locator('#dlg h2').textContent()).includes('棚の中の宝物') && await p.locator('.shelfpick').count() === 2);
  check('写真を1枚送る', await p.evaluate(() => window.__imgs) === 1);
  check('依頼文に今週の1本と好み', await p.evaluate(() => /本来のおすすめ:/.test(window.__prompt) && /私の好み/.test(window.__prompt)));
  await shot(p, 'shelf-result');
  await p.click('[data-pick="0"]'); await p.waitForTimeout(400);
  check('選んだ代わりをメモ', (await p.locator('.shelf').textContent()).includes('テスト・カベルネ'));

  // 図鑑に写真つきで残る
  await p.click('.tabs [data-tab=book]'); await p.waitForTimeout(200);
  check('図鑑に写真つきで入る', await p.locator('.find').count() === 1 && await p.locator('.find img').count() === 1);
  await p.click('.find'); await p.waitForTimeout(200);
  check('詳細に元のおすすめを表示', (await p.locator('#dlg').textContent()).includes('の代わりに選んだ1本'));
  await p.fill('#findMemo', 'おいしかった'); await p.click('#dlg [data-save]'); await p.waitForTimeout(200);
  await p.click('[data-act=findnew]');
  const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#dlg [data-photo]')]);
  await fc2.setFiles(PHOTO); await p.waitForTimeout(500);
  check('手動記録で写真のプレビュー', await p.locator('#findPrev').isVisible());
  await p.fill('#findName', 'テスト・ビアンコ'); await p.fill('#findPrice', '税込990円'); await p.click('#dlg [data-save]'); await p.waitForTimeout(300);
  check('手動でも記録できる', await p.locator('.find').count() === 2);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('friday-sommelier.v1')).finds.map(f => f.memo));
  check('メモが保存される', saved.includes('おいしかった'), saved);
  await p.reload(); await p.waitForTimeout(400); await p.click('.tabs [data-tab=book]'); await p.waitForTimeout(200);
  check('再読み込み後も写真が残る', await p.locator('.find img').count() === 2);
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし(claude.ai 版)', !p.errors.length, p.errors);
};
