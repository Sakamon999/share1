// 木曜公開のスケジュール、ネット注文の締切、カレンダー、金曜公開時代の記録の引き継ぎ
const fs = require('fs');
const { openAt, check, overflow } = require('./lib');
module.exports = async (browser, base) => {
  const open = async (now, opt) => { const p = await openAt(browser, base, now, opt); if (await p.locator('[data-act=open]').count()) { await p.click('[data-act=open]'); await p.waitForTimeout(100); } return p; };
  const routes = p => p.locator('.route .t').allTextContents();

  let p = await open('2026-12-02T20:00');
  check('水曜の夜はカウントダウン', await p.locator('.count').count() === 1);
  check('公開日は木曜と案内される', (await p.locator('.locked .muted').first().textContent()).includes('12月3日(木)'));
  p = await open('2026-12-03T05:00');
  check('木曜の公開時刻前はまだ見えない', await p.locator('.count').count() === 1);

  p = await open('2026-12-03T07:30');
  check('木曜の公開後は今週の1本が出る', await p.locator('.hero').count() === 1);
  check('締切前はネット通販が候補に入る', (await routes(p)).includes('ネット通販'), await routes(p));
  check('締切までの残り時間を表示', (await p.locator('.deadline').textContent()).includes('木曜'));
  await p.click('[data-tab=settings]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=ics]')]);
  const ics = fs.readFileSync(await dl.path(), 'utf8');
  check('カレンダーは毎週木曜', ics.includes('RRULE:FREQ=WEEKLY;BYDAY=TH'), ics.match(/RRULE:\S+/));
  check('カレンダーの時刻は公開時刻', /DTSTART:\d{8}T070000/.test(ics), ics.match(/DTSTART:\S+/));

  p = await open('2026-12-03T15:00');
  check('締切後はネット通販を外す', !(await routes(p)).includes('ネット通販'), await routes(p));
  check('締切後の案内を表示', await p.locator('.deadline.late').count() === 1);
  p = await open('2026-12-04T10:00');
  check('金曜も同じ週の1本を表示', await p.locator('.hero').count() === 1);
  p = await open('2026-12-07T09:00');
  check('月曜は次の木曜までのカウントダウン', await p.locator('.count').count() === 1);

  p = await open('2026-12-03T09:00', { init: () => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('friday-sommelier.v1', JSON.stringify({ settings: { min: 1000, max: 3000 }, plan: { week: '', food: [], occasion: 'relax' }, weeks: { '2026-12-04': { skipped: [], status: 'bought', id: 'duboeuf-bv' } }, notes: [], fav: [], ng: [], weather: {} })); } } });
  check('金曜キーの手配済みを引き継ぐ', (await p.locator('.status-ok').first().textContent().catch(() => '')).includes('手配済み'));
  const keys = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('friday-sommelier.v1')).weeks));
  check('週のキーが木曜に移る', keys.join() === '2026-12-03', keys);
  check('はみ出しなし', await overflow(p) === 0);
  check('エラーなし', !p.errors.length, p.errors);
};
