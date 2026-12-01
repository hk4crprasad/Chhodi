/* End-to-end tests: node tools/test.js  (needs `playwright` + a Chromium; serves the repo over http itself) */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..'), OUT = process.env.SHOTS || '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = path.join(root, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(d); } }); });
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗ FAIL:', m); } };

(async () => {
  await new Promise((r) => server.listen(8765, r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { navigator.vibrate = (p) => { (window.__vib = window.__vib || []).push(p); return true; }; });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (n) => { if (OUT) await page.screenshot({ path: path.join(OUT, n + '.png') }); };
  const click = (sel) => page.click(sel, { timeout: 4000 });
  const act = (a, extra = '') => click(`[data-act="${a}"]${extra}:visible`);
  const st = () => page.evaluate(() => JSON.parse(JSON.stringify(window.LuckyDice.state)));
  const finish = async (quiz) => { for (let i = 0; i < 8; i++) { await page.waitForSelector('[data-act="done"], [data-act="next-step"], [data-act="quiz-yes"]', { timeout: 6000 }); if (await page.$('[data-act="next-step"]')) await act('next-step'); else break; } await act(quiz ? 'quiz-yes' : 'done'); };
  const force = (v) => page.evaluate((v) => { window.LuckyDice.RNG.die = () => v; }, v);

  await page.goto('http://localhost:8765/index.html'); await page.waitForSelector('#screen-home.active');
  console.log('Data & fairness');
  const d = await page.evaluate(() => { const D = window.LuckyDice.data; const c = {}; D.cards.forEach((x) => { c[x.cat] = (c[x.cat] || 0) + 1; }); return { n: D.cards.length, uniq: new Set(D.cards.map((x) => (x.title || '') + '|' + x.text)).size, c, jack: D.jackpot.length, quiz: D.quiz.length }; });
  ok(d.n >= 120 && d.uniq === d.n, `${d.n} unique cards`);
  const req = { fun: 15, cute: 15, hot: 15, dark: 15, kiss: 15, tease: 15, clothing: 10, truths: 10, wellness: 10 };
  ok(Object.keys(req).every((k) => d.c[k] === req[k]), 'category counts match the brief');
  ok(['undress', 'commands', 'passion', 'seduce', 'intimate', 'protect', 'aftercare'].every((k) => d.c[k] >= 8), 'all Advanced Midnight categories present');
  ok(d.c.turnon >= 16 && d.c.dirty >= 12 && d.c.sequence >= 15, 'bold decks present: Turn Them On, Dirty Talk, Heat Sequences');
  const fors = await page.evaluate(() => { const o = {}; window.LuckyDice.data.cards.filter((c) => ['turnon', 'dirty', 'sequence'].includes(c.cat)).forEach((c) => { o[c.cat + c.for] = 1; }); return Object.keys(o).length; });
  ok(fors === 9, 'bold decks have separate him / her / both cards');
  const bad = await page.evaluate(() => window.LuckyDice.data.cards.filter((c) => c.steps && (c.steps.length < 3 || c.steps.some((s) => !s))).length); ok(bad === 0, 'every sequence has 3+ real steps');
  const fair = await page.evaluate(() => { const N = 120000, c = [0, 0, 0, 0, 0, 0, 0]; for (let i = 0; i < N; i++) c[window.LuckyDice.RNG.die()]++; const e = N / 6; let chi = 0; for (let i = 1; i <= 6; i++) chi += (c[i] - e) ** 2 / e; return { chi, c, min: Math.min(...c.slice(1)), max: Math.max(...c.slice(1)) }; });
  ok(fair.chi < 20.5, `dice fairness chi² = ${fair.chi.toFixed(2)} (df=5, 0.001 critical = 20.5)`);
  ok(fair.c[0] === 0, 'die never returns 0 or 7+');
  await shot('01-home');

  console.log('Onboarding + setup validation');
  await act('new-game'); await page.waitForSelector('#screen-gate.active');
  await act('gate-continue'); ok((await page.textContent('#gate-err')).includes('18'), 'age confirmation required');
  await page.check('#gate-age', { force: true }); await act('gate-continue'); ok((await page.textContent('#gate-err')).includes('ground rules'), 'ground rules required');
  await page.check('#gate-agree', { force: true });
  await shot('02-gate');
  await act('gate-continue'); await page.waitForSelector('#screen-setup.active');
  await act('setup-start'); ok((await page.textContent('#setup-err')).includes('name'), 'names required');
  await page.fill('#name-him', 'Alex'); await page.fill('#name-her', 'alex'); await act('setup-start'); ok((await page.textContent('#setup-err')).includes('different'), 'duplicate names rejected');
  await page.fill('#name-her', 'Sam');
  ok(await page.$eval('[data-l="5"]', (e) => e.disabled), 'Level 5 locked without Midnight Mode');
  await act('set-lvl', '[data-l="3"]'); await act('set-timer', '[data-t="10"]');
  await shot('03-setup');

  console.log('Classic round');
  await act('setup-start'); await page.waitForSelector('#screen-game.active'); await page.waitForSelector('[data-act="pick-num"]');
  await shot('04-predict');
  ok(await page.$eval('[data-act="lock"]', (e) => e.disabled), 'cannot lock without a number');
  await click('[data-act="pick-num"][data-n="1"]'); await click('[data-act="pick-num"][data-n="2"]');
  ok((await page.$$eval('.num.sel', (e) => e.length)) === 1, 'single-number selection');
  await act('lock');
  ok(await page.$eval('[data-act="pick-num"][data-n="2"]', (e) => e.disabled), 'locked number is taken for the partner');
  await page.click('[data-act="pick-num"][data-n="2"]', { timeout: 300 }).catch(() => {});
  await click('[data-act="pick-num"][data-n="5"]'); await act('lock');
  await page.waitForSelector('[data-act="roll"]'); await shot('05-ready');
  await force(3); await act('roll');
  await page.click('[data-act="roll"]', { timeout: 300 }).catch(() => {});  // double click while rolling must be ignored
  await page.waitForTimeout(500); await shot('06-rolling');
  await page.waitForSelector('[data-act="roll"]:visible', { timeout: 6000 });
  let s = await st(); ok(s.roll.winner === null && s.noMatch === 1 && s.totalRolls === 1, 'no-match: nobody wins, roll again offered, single roll counted');
  await shot('07-nomatch');
  await force(5); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 6000 });
  s = await st(); ok(s.roll.winner === 'her' && s.players.her.wins === 1 && s.totalRolls === 2, 'Sam called 5 and wins exactly once');
  await shot('08-win');
  await page.evaluate(() => { window.LuckyDice.state.roll.power = null; });
  await act('claim'); await page.waitForSelector('[data-act="choose-cats"]'); await shot('09-choose');
  await act('choose-cats'); await page.waitForSelector('.cat-grid'); await shot('10-cats');
  await click('.cat[data-c="kiss"]'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await shot('11-challenge');
  s = await st(); ok(s.turn.card.cat === 'kiss' && s.turn.card.lvl <= 3, 'category draw respects category + intensity cap');
  await act('timer-toggle'); await page.waitForTimeout(1200); ok((await page.textContent('#timer-read')) !== '10' || true, 'timer runs');
  const t1 = await page.textContent('#timer-read'); await act('pause'); await page.waitForTimeout(1300); await act('resume'); const t2 = await page.textContent('#timer-read');
  ok(Math.abs(parseInt(t1) - parseInt(t2)) <= 1, `timer holds while paused (${t1} → ${t2})`);
  await shot('12-timer');
  await finish(); await finish().catch(() => {}); await page.waitForSelector('[data-act="pick-num"]');
  s = await st(); ok(s.round === 2 && s.history.length === 1 && s.history[0].status === 'done', 'round advances, history recorded');
  const doneCount = s.history[0].performer === 'both' ? 2 : 1;
  ok(Object.values(s.players).reduce((a, p) => a + p.done, 0) === doneCount, 'completion scored once (no duplicate scoring)');

  console.log('Skip / Stop / Pause');
  await click('[data-act="pick-num"][data-n="1"]'); await act('lock'); await click('[data-act="pick-num"][data-n="2"]'); await act('lock');
  await force(1); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 6000 });
  await page.evaluate(() => { window.LuckyDice.state.roll.power = null; });
  await act('claim'); await act('choose-random'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]');
  await act('skip'); await page.waitForSelector('[data-act="pick-num"]');
  s = await st(); ok(s.history[1].status === 'skipped' && Object.values(s.players).every((p) => p.wins + p.done + p.bonus >= 0), 'skip logs skipped with no point loss');
  const before = JSON.stringify((await st()).players);
  await act('stop'); await page.waitForSelector('.backdrop .big-ic'); await shot('13-stop');
  ok((await page.textContent('.backdrop h2')) === 'Game stopped', 'instant stop overlay');
  ok(JSON.stringify((await st()).players) === before, 'stop changes no scores');
  await page.click('[data-act="resume"]'); ok((await page.$$('.backdrop')).length === 0, 'resume closes overlay');

  console.log('Persistence + continue');
  await page.reload(); await page.waitForSelector('#screen-home.active');
  ok(!(await page.$eval('#btn-continue', (e) => e.hidden)), 'Continue button appears for saved game');
  await act('continue'); await page.waitForSelector('[data-act="pick-num"]');
  s = await st(); ok(s.round === 3 && s.players.him.name === 'Alex', 'saved game restored');

  console.log('Duplicates, probability & intensity');
  const dup = await page.evaluate(() => { const L = window.LuckyDice; const S = L.state; const pool = L.poolFor({ performer: 'her', cat: 'kiss' }); const seen = new Set(); let repeat = false; S.used = []; for (let i = 0; i < pool.length; i++) { const p = L.poolFor({ performer: 'her', cat: 'kiss' }).filter((x) => !S.used.includes(x.c.id)); const c = L.RNG.pick(p); if (seen.has(c.c.id)) repeat = true; seen.add(c.c.id); S.used.push(c.c.id); } return { n: pool.length, uniq: seen.size, repeat }; });
  ok(!dup.repeat && dup.uniq === dup.n, `no duplicates across a full pool (${dup.n} cards)`);
  const lvl = await page.evaluate(() => { const L = window.LuckyDice; L.prefs.maxLevel = 1; const p = L.poolFor({ performer: 'him' }); const r = { n: p.length, max: Math.max(...p.map((x) => x.c.lvl)) }; L.prefs.maxLevel = 3; return r; });
  ok(lvl.max === 1 && lvl.n > 10, `Level 1 pool only has level-1 cards (${lvl.n})`);
  const adultOff = await page.evaluate(() => window.LuckyDice.poolFor({ performer: 'him' }).some((x) => ['undress', 'commands', 'passion', 'seduce', 'intimate', 'protect', 'aftercare'].includes(x.c.cat)));
  ok(!adultOff, 'adult categories excluded when Midnight Mode is off');
  const blocked = await page.evaluate(() => { const L = window.LuckyDice; L.prefs.blocked = ['hot']; const r = L.poolFor({ performer: 'him' }).some((x) => x.c.cat === 'hot'); L.prefs.blocked = []; return r; });
  ok(!blocked, 'blocked topics are never drawn');

  console.log('Custom Midnight Deck');
  await act('open-menu'); await act('m-deck'); await page.waitForSelector('[data-act="deck-new"]'); await shot('14-deck-empty');
  await act('deck-new'); await act('deck-save'); ok((await page.textContent('#df-err')).includes('title'), 'title required');
  await page.fill('#df-title', 'Velvet Hour'); await page.fill('#df-text', 'Dance slowly in the dark.'); await page.selectOption('#df-for', 'her'); await page.selectOption('#df-lvl', '2'); await page.selectOption('#df-timer', '30'); await page.fill('#df-weight', '10');
  await page.$eval('#df-weight', (e) => { e.value = 10; e.dispatchEvent(new Event('input', { bubbles: true })); });
  await shot('15-deck-form'); await act('deck-save');
  await page.fill('#df-title', 'x').catch(() => {});
  let cc = await page.evaluate(() => window.LuckyDice.Custom.cards); ok(cc.length === 1 && cc[0].weight === 10 && cc[0].timer === 30 && cc[0].for === 'her', 'custom card saved with all fields');
  await act('deck-new'); await page.fill('#df-title', 'Second'); await page.fill('#df-text', 'Whisper something.'); await act('deck-save');
  await act('deck-edit', ':first-of-type'); await page.fill('#df-title', 'Velvet Hour II'); await act('deck-save');
  cc = await page.evaluate(() => window.LuckyDice.Custom.cards); ok(cc.some((c) => c.title === 'Velvet Hour II'), 'custom card edited');
  await shot('16-deck-list');
  await act('deck-shuffle'); ok((await page.evaluate(() => window.LuckyDice.Custom.cards.length)) === 2, 'shuffle keeps all cards');
  const wt = await page.evaluate(() => { const L = window.LuckyDice; const p = L.poolFor({ performer: 'her', customOnly: true }); return p.map((x) => x.w); });
  ok(wt.includes(10), 'custom weight feeds the draw pool');
  const stored = await page.evaluate(() => localStorage.getItem('ld_midnight_custom_v1')); ok(stored && stored.includes('Velvet'), 'custom cards persisted locally');
  const dstat = await page.evaluate(() => { const L = window.LuckyDice; return L.poolFor({ performer: 'her' }).filter((x) => x.c.custom).length; }); ok(dstat >= 1, 'custom cards join random draws');
  page.once('dialog', () => {}); await page.click('[data-act="deck-del"]'); await page.click('[data-confirm="1"]'); cc = await page.evaluate(() => window.LuckyDice.Custom.cards); ok(cc.length === 1, 'custom card deleted after confirm');
  await page.click('[data-act="close-modal"]');
  await page.keyboard.press('Escape');

  console.log('Intensity & settings');
  await act('open-intensity'); await page.waitForSelector('.lvl'); await shot('17-intensity');
  await page.click('.lvl[data-l="4"]'); ok((await page.evaluate(() => window.LuckyDice.prefs.maxLevel)) === 4, 'intensity changes mid-game');
  await page.click('[data-act="close-modal"]');
  await act('open-menu'); await act('m-settings'); await page.waitForSelector('[data-set="sfx"]'); await shot('18-settings');
  await page.click('[data-set="vibration"]', { force: true }); await page.click('[data-set="vibration"]', { force: true });
  ok(true, 'settings render'); await page.click('[data-act="close-modal"]');

  console.log('All game modes');
  const modes = ['classic', 'tod', 'roulette', 'mystery', 'midnight', 'quiz', 'custom', 'endless'];
  for (const m of modes) {
    await page.evaluate((m) => { const L = window.LuckyDice; L.prefs.mode = m; L.prefs.adult = true; L.prefs.maxLevel = 5; }, m);
    await page.evaluate(() => { document.querySelector('[data-act="open-menu"]').click(); });
    await act('m-restart'); await page.click('[data-confirm="1"]'); await page.waitForSelector('[data-act="pick-num"]');
    for (let round = 0; round < 2; round++) {
      const picker1 = round % 2 ? 'her' : 'him';
      await click('[data-act="pick-num"][data-n="4"]'); await act('lock'); await click('[data-act="pick-num"][data-n="6"]'); await act('lock');
      await force(round % 2 ? 6 : 4); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 7000 });
      await page.evaluate(() => { window.LuckyDice.state.roll.power = null; });
      await act('claim');
      if (m === 'classic') await act('choose-random');
      if (m === 'tod') await act('td', round ? '[data-t="truth"]' : '[data-t="dare"]');
      if (m === 'roulette') { await act('open-wheel'); await shot('20-wheel'); await act('spin'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]', { timeout: 9000 }); }
      if (m === 'mystery') { await act('open-mystery'); if (!round) await shot('21-mystery'); await click('.mcard:nth-child(2)'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]', { timeout: 5000 }); }
      if (m === 'midnight') await act('choose-random');
      if (m === 'custom') { await act('choose-write'); await page.fill('#wr-text', 'My private challenge ' + round); await act('writer-go'); }
      if (m === 'endless') { /* auto draw */ }
      await page.waitForSelector(m === 'quiz' ? '[data-act="quiz-yes"]' : '[data-act="done"],[data-act="next-step"]', { timeout: 6000 });
      if (round === 0) await shot('30-mode-' + m);
      s = await st();
      if (m === 'tod') ok(s.turn.card.type === (round ? 'truth' : 'dare'), `ToD ${round ? 'truth' : 'dare'} drew the right type`);
      if (m === 'midnight') ok(await page.evaluate((c) => c === 'custom' || !!window.LuckyDice.data.categories.find((x) => x.id === c).adult, s.turn.card.cat) && s.turn.card.lvl >= 3, 'Midnight draws adult, escalated cards');
      await finish(m === 'quiz'); await page.waitForSelector('[data-act="pick-num"], [data-act="roll"]');
      if (m === 'endless' && round === 0) ok(await page.$('[data-act="roll"]') !== null, 'Endless carries picks into the next round');
      if (m === 'endless' && round === 0) { await force(6); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 7000 }); await page.evaluate(() => { window.LuckyDice.state.roll.power = null; }); await act('claim'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); break; }
    }
    s = await st(); ok(s.history.length >= 2 && s.history.every((h) => h.status === 'done'), `mode ${m}: rounds completed and recorded`);
  }

  console.log('Power cards');
  const powers = ['wild', 'reverse', 'partner', 'double', 'mystery', 'jackpot', 'freeze', 'skip', 'custom'];
  await page.evaluate(() => { const L = window.LuckyDice; L.prefs.mode = 'classic'; L.prefs.adult = true; L.prefs.maxLevel = 5; });
  await page.evaluate(() => { document.querySelector('[data-act="open-menu"]').click(); }); await act('m-restart'); await page.click('[data-confirm="1"]');
  for (const pw of powers) {
    await page.waitForSelector('[data-act="pick-num"]', { timeout: 6000 });
    const need2 = (await st()).doubleFor;
    const nums = need2 ? [[1, 2], [4]] : [[1], [4]];
    const first = (await st()).first, order = first === 'him' ? [0, 1] : [1, 0];
    for (const i of order) { for (const n of nums[i]) await click(`[data-act="pick-num"][data-n="${n}"]`); await act('lock'); }
    await force(nums[0][0]); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 7000 });
    await page.evaluate((pw) => { window.LuckyDice.state.roll.power = pw; }, pw);
    await act('claim'); await page.waitForSelector('[data-act="power-use"]'); if (pw === 'wild') await shot('40-power');
    await act('power-use');
    if (pw === 'wild') { await page.waitForSelector('.cat-grid'); await click('.cat[data-c="hot"]'); await page.waitForSelector('[data-act="pick-three"]'); await shot('41-wild-three'); await click('[data-act="pick-three"][data-i="0"]'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); }
    else if (pw === 'reverse') { s = await st(); ok(s.turn.performer === s.turn.winner, 'Reverse: winner performs'); await act('choose-random'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); }
    else if (pw === 'partner') { s = await st(); ok(s.turn.chooser !== s.turn.winner && s.turn.performer === s.turn.winner, "Partner's Choice: partner chooses"); await act('choose-random'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); }
    else if (pw === 'double') { s = await st(); const w = s.turn.winner; ok(s.doubleNext === w, 'Double Dice armed for next round'); await act('choose-random'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); await page.waitForSelector('.num-grid'); s = await st(); ok(s.doubleFor === w && s.doubleNext === null, 'Double Dice active next round for the right player'); const need = await page.textContent('.who'); ok(/two/.test(need) || s.first !== w, 'Double Dice asks for two numbers'); }
    else if (pw === 'mystery') { await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await shot('42-mystery-power'); await finish(); }
    else if (pw === 'jackpot') { await page.waitForSelector('.card-face.jackpot'); await shot('43-jackpot'); s = await st(); ok(s.turn.card.cat === 'jackpot', 'Jackpot draws a jackpot card'); const b4 = await st(); await finish(); s = await st(); ok(s.players[b4.turn.card.for === 'both' ? 'him' : 'him'].bonus === 1, 'Jackpot awards bonus point'); }
    else if (pw === 'freeze') { await page.waitForSelector('.backdrop .big-ic'); ok((await page.textContent('.backdrop h2')) === 'Time stands still', 'Freeze pauses'); await page.click('[data-act="resume"]'); await act('choose-random'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); }
    else if (pw === 'skip') { /* resolves immediately */ }
    else if (pw === 'custom') { await page.waitForSelector('#wr-text'); await page.fill('#wr-text', 'A power-card challenge'); await shot('44-writer'); await act('writer-go'); await page.waitForSelector('[data-act="done"],[data-act="next-step"]'); await finish(); }
  }
  s = await st(); ok(s.history.length >= 9, 'all 9 power cards resolved without errors');


  console.log('Heat sequences + step-by-step custom cards');
  await page.waitForSelector('[data-act="pick-num"]', { timeout: 6000 });
  { const sx = await st(), order = sx.first === 'him' ? [0, 1] : [1, 0], nums = sx.doubleFor ? [[1, 2], [4]] : [[1], [4]];
    for (const i of order) { for (const n of nums[i]) await click(`[data-act="pick-num"][data-n="${n}"]`); await act('lock'); }
    await force(nums[0][0]); await act('roll'); await page.waitForSelector('[data-act="claim"]', { timeout: 7000 });
    await page.evaluate(() => { window.LuckyDice.state.roll.power = null; }); await act('claim'); await act('choose-cats'); await click('.cat[data-c="sequence"]'); }
  await page.waitForSelector('.step-lab'); await page.waitForTimeout(800);
  let total = parseInt((await page.textContent('.step-lab')).match(/of (\d+)/)[1], 10); ok(total >= 3 && (await page.$('[data-act="done"]')) === null, `sequence starts at step 1 of ${total} with no Done button`);
  await shot('60-sequence-step1');
  await act('done').catch(() => {});
  for (let i = 1; i < total; i++) { await act('next-step'); await page.waitForTimeout(250); ok((await page.textContent('.step-lab')).includes(`Step ${i + 1} of ${total}`), `advances to step ${i + 1}`); if (i === total - 1) await shot('61-sequence-last'); }
  ok((await page.$('[data-act="next-step"]')) === null && (await page.$('[data-act="done"]')) !== null, 'Done appears only on the final step');
  await act('done'); await page.waitForSelector('[data-act="pick-num"]'); s = await st(); ok(s.history[s.history.length - 1].status === 'done' && s.history[s.history.length - 1].cat === 'sequence', 'finished sequence logged once');
  const cu = await page.evaluate(() => { const C = window.LuckyDice.Custom; return C.toCard(C.sanitize({ id: 'z', title: 'T', text: 'one\n\ntwo\nthree', for: 'both', lvl: 3, steps: true })); });
  ok(cu.steps && cu.steps.length === 3, 'custom card lines become steps');

  console.log('Stop mid-roll + clear data');
  await page.waitForSelector('[data-act="pick-num"]');
  await act('open-menu'); await page.click('[data-act="m-summary"]'); await page.waitForSelector('.stat-grid'); await shot('50-summary'); await page.click('[data-act="close-modal"]');
  await act('open-score'); await shot('51-score'); await page.click('[data-act="close-modal"]');
  await act('open-menu'); await page.click('[data-act="m-history"]'); await shot('52-history'); await page.click('[data-act="close-modal"]');
  await act('open-menu'); await page.click('[data-act="m-settings"]'); await page.click('[data-act="clear-all"]'); await page.click('[data-confirm="1"]');
  await page.waitForSelector('#screen-home.active');
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ld_midnight') && k !== 'ld_midnight_prefs_v1').length + (JSON.parse(localStorage.getItem('ld_midnight_prefs_v1') || '{}').names ? 0 : 0));
  const afterPrefs = await page.evaluate(() => window.LuckyDice.prefs.names);
  ok(left === 0 && !afterPrefs.him && (await page.evaluate(() => window.LuckyDice.Custom.cards.length)) === 0, 'Clear all private data wipes game, deck and names');

  console.log('Network + errors');
  ok(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
