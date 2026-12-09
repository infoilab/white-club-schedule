'use strict';
// Finite offline checks. ALL Playwright requests use the existing intercepted .invalid fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const UI_ROOT = process.env.WHITECLUB_UI_HARNESS || path.resolve(__dirname, '..', '..', 'white-club-ui-tests');
const { chromium } = require(require.resolve('playwright', { paths: [UI_ROOT] }));
const { setup } = require(path.join(UI_ROOT, 'test-ui.cjs'));
const ROOT = path.resolve(__dirname, '..');
const titles = p => p.locator('#ee-sessions [data-field="title"]').evaluateAll(es => es.map(e => e.value));
const dates = p => p.locator('#ee-sessions [data-field="date"]').evaluateAll(es => es.map(e => e.value));
const field = (p, i, f) => p.locator(`#ee-sessions [data-row="${i}"] [data-field="${f}"]`);
const byId = (p, id, f) => p.locator(`#ee-sessions [data-session-id="${id}"] [data-field="${f}"]`);
const records = p => p.evaluate(() => readIlabTestEvents());
const cancel = p => p.locator('#event-editor-form').getByRole('button', { name: '取消', exact: true }).click();
async function save(p) { await p.locator('#ee-save').click(); await p.locator('#modal-event-editor').waitFor({ state: 'hidden' }); }
async function whole(p, id) { await p.evaluate(id => openEventEditor(feedEvents.find(e => e.id === id)), id); await p.locator('input[name="ee-scope"][value="series"]').locator('..').click(); await p.locator('#ee-preserve-past').uncheck(); }
async function plan(p, { start = 1, term = 1, count = 5, parts = 2, lessons = 4, a = '2026-11-21', b = '2026-11-22' } = {}) {
  await p.evaluate(() => openEventEditor(null));
  await p.locator('#ee-title').fill('古文'); await p.locator('[data-booking-mode="plan"]').click();
  await p.locator('#ee-naming-mode').selectOption('classical'); await p.locator('#ee-start-no').fill(String(start));
  await p.locator('#ee-term').fill(String(term)); await p.locator('#ee-lessons-per-term').fill(String(lessons));
  await p.locator('#ee-parts').fill(String(parts)); await p.locator('#ee-first-date').fill(a);
  if (parts > 1) await p.locator('#ee-first-date-b').fill(b);
  await p.locator('#ee-count').fill(String(count)); await p.locator('#ee-skip-holidays').uncheck(); await p.locator('#ee-regen').click();
}
const expectedTitles = (start, term, count, parts = 2, lessons = 4) => Array.from({ length: count * parts }, (_, i) => {
  const ordinal = (term - 1) * lessons + start + Math.floor(i / parts);
  return `古文 L${(ordinal - 1) % lessons + 1}・${Math.floor((ordinal - 1) / lessons) + 1}期・${i % parts + 1}節 ${(ordinal - 1) % lessons + 1}/${lessons}`;
});
const stable = es => es.map(({ id, title, date, startTime, endTime, remark, lessonIdentity }) => ({ id, title, date, startTime, endTime, remark: remark || '', lessonIdentity })).sort((a, b) => a.id.localeCompare(b.id));
async function pureSafety() {
  const source = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').split('<script>').at(-1).split('</script>')[0];
  const helpers = source.slice(source.indexOf('    function normalizeCourseNaming('), source.indexOf('    function buildWeeklyBookingPlan('));
  const c = vm.createContext({}); vm.runInContext(helpers, c); const plain = x => JSON.parse(JSON.stringify(x));
  const legacy = { mode: 'classical', startNo: 9, term: 3, parts: 2 };
  const modern = { mode: 'classical', startNo: 17, term: 5, parts: 2, lessonsPerTerm: 4 };
  const reset = { mode: 'classical', startNo: 4, term: 1, parts: 2, lessonsPerTerm: 4, restartPerTerm: true };
  assert.deepEqual(plain(c.normalizeCourseNaming({ ...legacy, restartPerTerm: false })), legacy);
  assert.deepEqual(plain(c.normalizeCourseNaming({ ...modern, restartPerTerm: false })), modern);
  assert.deepEqual(plain(c.normalizeCourseNaming({ ...reset, privateNote: 'DROP' })), reset);
  for (const bad of ['true', 1, null, undefined]) assert.throws(() => c.normalizeCourseNaming({ ...reset, restartPerTerm: bad }));
  for (const bad of [{ ...legacy, restartPerTerm: true }, { ...reset, mode: 'general' }, { ...reset, startNo: 5 }]) assert.throws(() => c.normalizeCourseNaming(bad));
  assert.deepEqual(plain(c.courseLessonIdentity(reset, 2)), { lessonNo: 5, term: 2, offering: 1 });
  assert.equal(c.courseLessonTitle('古文', reset, 2), '古文 L1・2期・1節 1/4');
  assert.equal(c.courseLessonTitle('古文', legacy, 1), '古文 L9・3期・2節');
  assert.equal(c.courseLessonTitle('古文', modern, 8), '古文 L21・6期・A場 1/4');
  assert.deepEqual([0, 1, 2, 6].map(offset => c.courseLessonTitle('古文', modern, offset)), ['古文 L17・5期・A場 1/4', '古文 L17・5期・B場 1/4', '古文 L18・5期・A場 2/4', '古文 L20・5期・A場 4/4']);
  for (const canonical of ['古文 L18・5期・A場', '古文 L1・2期・2節', '古文 L9(第3期) 1']) {
    const naming = canonical.includes('2期') ? reset : modern;
    const progressed = c.courseLessonProgressTitle(canonical, naming);
    assert.equal(progressed, `${canonical} ${canonical.includes('L18') ? 2 : 1}/4`);
    assert.deepEqual(plain(c.parseCourseLessonTitle(progressed)), plain(c.parseCourseLessonTitle(canonical)));
    assert.deepEqual(plain(c.savedLessonIdentity({ title: progressed, naming })), plain(c.savedLessonIdentity({ title: canonical, naming })));
    assert.equal(c.courseLessonProgressTitle(progressed, naming), progressed);
  }
  assert.equal(c.courseLessonProgressTitle('古文 L9・3期・2節', legacy), '古文 L9・3期・2節');
  assert.equal(c.courseLessonProgressTitle('手寫名稱', modern), '手寫名稱');
  for (const suffix of ['0/4', '5/4', '1/0', '1/61']) {
    const invalid = `古文 L18・5期・A場 ${suffix}`;
    assert.equal(c.parseCourseLessonTitle(invalid), null);
    assert.equal(c.courseLessonProgressTitle(invalid, modern), invalid);
  }
  const title = '古文 L1・2期・2節';
  assert.deepEqual(plain(c.savedLessonIdentity({ title, naming: reset })), { lessonNo: 5, term: 2, offering: 2 });
  assert.deepEqual(plain(c.savedLessonIdentity({ title })), { lessonNo: 1, term: 2, offering: 2 });
  assert.deepEqual(plain(c.savedLessonIdentity({ title, naming: { ...reset, restartPerTerm: false } })), { lessonNo: 1, term: 2, offering: 2 });
  assert.deepEqual(plain(c.savedLessonIdentity({ title, naming: reset, lessonIdentity: { lessonNo: 12, term: 3, offering: 1 } })), { lessonNo: 12, term: 3, offering: 1 });
  assert.equal(c.savedLessonIdentity({ title: '手寫名稱', naming: reset, sessionNo: 3 }), null);
  assert.equal(c.savedLessonIdentity({ title: '古文 L5・2期・1節', naming: reset }), null);
  const publicHelper = source.slice(source.indexOf('    function publicFeedPayload('), source.indexOf('    function getTypeStyle('));
  c.FORMAL_FEED = true; c.formalObject = x => !!x && typeof x === 'object' && !Array.isArray(x); vm.runInContext(publicHelper, c);
  const cleaned = plain(c.publicFeedPayload({ events: [{ id: 'reset', title, naming: { ...reset, privateNote: 'DROP' }, lessonIdentity: { lessonNo: 5, term: 2, offering: 2 }, remark: 'PRIVATE', wcLessonIdentity: 'PRIVATE JSON' }] }));
  assert.deepEqual(cleaned.events[0].naming, reset); assert.equal(cleaned.events[0].remark, undefined); assert.equal(cleaned.events[0].wcLessonIdentity, undefined);
  const send = source.slice(source.indexOf('    async function sendCalendarWrite('), source.indexOf('    /**', source.indexOf('    async function sendCalendarWrite(')));
  let fetches = 0, tokens = 0;
  const gate = vm.createContext({ ILAB_TEST_MODE: false, FORMAL_FEED: true, approvedCloudUser: () => true, cloudUser: { getIdToken: async () => { tokens++; return 'OFFLINE_FAKE_TOKEN'; } }, cloudSyncReady: true, cloudAuthGeneration: 1,
    feedBridgeCapabilities: { courseNaming: true, courseOfferings: true, sessionRemarks: true }, ACTIVE_FEED_URL: 'https://must-not-contact.invalid/', fetch: async () => { fetches++; return { ok: true, json: async () => ({ ok: true }) }; } });
  vm.runInContext(send, gate);
  await assert.rejects(gate.sendCalendarWrite({ action: 'create', naming: reset }), /每期重編/); assert.equal(fetches, 0); assert.equal(tokens, 0);
  gate.feedBridgeCapabilities.courseTermNumbering = true;
  await gate.sendCalendarWrite({ action: 'create', naming: reset }); assert.equal(fetches, 1); assert.equal(tokens, 1);
  const cacheHelper = source.slice(source.indexOf('    function loadFeedCache('), source.indexOf('    let feedRefreshQueued'));
  gate.FEED_CACHE_KEY = 'offline-cache'; gate.readLocalJSON = () => ({ payload: { capabilities: { courseTermNumbering: true }, events: [] }, savedAt: 1 });
  gate.applyFeedPayload = payload => { gate.feedBridgeCapabilities = payload.capabilities; }; gate.publicFeedPayload = x => x;
  vm.runInContext(cacheHelper, gate); gate.loadFeedCache(); assert.deepEqual(plain(gate.feedBridgeCapabilities), {});
  await assert.rejects(gate.sendCalendarWrite({ action: 'create', naming: reset })); assert.equal(fetches, 1); assert.equal(tokens, 1);
  console.log('PASS pure strict true-only marker, unchanged four/five fields, global identities/local display, explicit saved marker/preference/public privacy, fresh capability before token/fetch');
}
(async () => {
  await pureSafety();
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  let cases = 0; const pass = text => console.log(`PASS ${++cases}: ${text}`);
  try {
    const t = await setup(browser), p = t.page; p.on('dialog', d => d.accept());
    await p.evaluate(() => { saveIlabTestEvents([]); document.getElementById('firebase-first-step-guide')?.classList.add('hidden'); document.querySelector('body > main').inert = false; document.querySelector('body > header').inert = false; });
    await plan(p); assert.deepEqual(await titles(p), expectedTitles(1, 1, 5));
    assert.deepEqual(await dates(p), ['2026-11-21', '2026-11-22', '2026-11-28', '2026-11-29', '2026-12-05', '2026-12-06', '2026-12-12', '2026-12-13', '2026-12-19', '2026-12-20']);
    assert.equal(await p.locator('#ee-list-count').innerText(), '5堂・10節'); assert.equal(await p.locator('#ee-naming-explanation').innerText(), '同週兩節・每期由 L1 開始');
    assert.equal(await p.locator('#ee-parts-label').innerText(), '每堂節數'); assert.equal(await p.locator('#ee-first-date-label').innerText(), '首堂第1節日期');
    assert.equal(await p.locator('#ee-first-date-b').locator('..').locator('span').innerText(), '首堂第2節日期');
    await cancel(p); assert.deepEqual(await records(p), []); pass('Nov21/22 phase1 L1, paired weekly L2/L3/L4, fifth content lesson phase2 L1; clear five-field mode and zero cancel writes');

    await plan(p, { start: 4, count: 2 }); assert.deepEqual(await titles(p), expectedTitles(4, 1, 2));
    await p.locator('#ee-add-session').click(); assert.deepEqual((await titles(p)).slice(-2), ['古文 L2・2期・1節 2/4', '古文 L2・2期・2節 2/4']);
    assert.equal(await p.locator('#ee-start-no').getAttribute('max'), '4'); const beforeBad = await titles(p);
    await p.locator('#ee-start-no').fill('5'); await p.locator('#ee-save').click(); assert.match(await p.locator('#ee-error').innerText(), /期內開始堂數/);
    assert.deepEqual(await titles(p), beforeBad); assert.deepEqual(await records(p), []); await cancel(p);
    await plan(p, { start: 4, term: 3, count: 2 }); await p.locator('#ee-interval').selectOption('2'); await p.locator('#ee-regen').click();
    assert.deepEqual(await titles(p), expectedTitles(4, 3, 2)); assert.deepEqual(await dates(p), ['2026-11-21', '2026-11-22', '2026-12-05', '2026-12-06']); await cancel(p);
    pass('local L4 crosses directly to next-phase L1; add means a whole content lesson; selected phase/interval retained; local start>4 rejected, never clamped');

    for (const [a, b] of [['2026-11-23', '2026-11-21'], ['2026-11-21', '2026-11-21'], ['2026-11-21', '2026-11-27']]) {
      await plan(p, { count: 2, a, b }); assert.equal(await p.locator('#ee-error').isVisible(), false);
      const next = await p.evaluate(ds => ds.map(d => addDaysYMD(d, 7)), [a, b]); assert.deepEqual(await dates(p), [a, b, ...next]); await cancel(p);
    }
    await plan(p, { count: 1 }); const anchorRows = await dates(p), anchorTitles = await titles(p);
    for (const b of ['2026-11-28', '2026-11-14']) {
      await p.locator('#ee-first-date-b').fill(b); await p.locator('#ee-regen').click(); assert.match(await p.locator('#ee-error').innerText(), /少於 7 日/);
      assert.deepEqual(await dates(p), anchorRows); assert.deepEqual(await titles(p), anchorTitles); assert.deepEqual(await records(p), []);
    }
    await cancel(p); pass('B can precede A, same-day and six-day anchors allowed; either-direction seven-day separation rejected atomically');

    await plan(p, { count: 2, a: '2026-12-25', b: '2026-12-26' }); await p.locator('#ee-skip-holidays').check(); await p.locator('#ee-regen').click();
    assert.deepEqual(await dates(p), ['2027-01-08', '2027-01-09', '2027-01-15', '2027-01-16']); assert.deepEqual(await titles(p), expectedTitles(1, 1, 2)); await cancel(p);
    await plan(p, { count: 1 }); await p.locator('#ee-skip-date').fill('2026-11-29'); await p.locator('#ee-add-session').click();
    assert.deepEqual((await dates(p)).slice(-2), ['2026-12-05', '2026-12-06']); assert.deepEqual((await titles(p)).slice(-2), ['古文 L2・1期・1節 2/4', '古文 L2・1期・2節 2/4']); await cancel(p);
    await plan(p, { count: 2 }); await p.locator('#ee-skip-date').fill('2026-11-22'); await p.locator('#ee-regen').click();
    assert.deepEqual(await dates(p), ['2026-11-28', '2026-11-29', '2026-12-05', '2026-12-06']); await cancel(p);
    pass('holiday in either configured session skips whole teaching week, including Jan1; second-session skip date pairs regen and +one without L gaps');

    await plan(p, { start: 4, count: 2, a: '2026-11-21', b: '2026-11-20' });
    await field(p, 3, 'title').fill('Phase 2 導讀手寫名稱');
    for (const i of [0, 3]) { await p.locator(`#ee-sessions [data-row="${i}"] summary`).click(); await field(p, i, 'remark').fill(`PRIVATE PHASE ${i === 0 ? 1 : 2}`); }
    await save(p); const saved = await records(p), first = saved.find(e => e.lessonIdentity.lessonNo === 4 && e.lessonIdentity.offering === 1), handwritten = saved.find(e => e.title === 'Phase 2 導讀手寫名稱');
    assert.deepEqual(saved.map(e => e.lessonIdentity).sort((a, b) => a.lessonNo - b.lessonNo || a.offering - b.offering), [{ lessonNo: 4, term: 1, offering: 1 }, { lessonNo: 4, term: 1, offering: 2 }, { lessonNo: 5, term: 2, offering: 1 }, { lessonNo: 5, term: 2, offering: 2 }]);
    assert.ok(saved.every(e => e.naming.restartPerTerm === true));
    await whole(p, handwritten.id); assert.equal(await p.locator('#ee-naming-mode').inputValue(), 'classical'); assert.equal(await p.locator('#ee-first-date').inputValue(), '2026-11-21'); assert.equal(await p.locator('#ee-first-date-b').inputValue(), '2026-11-20');
    const savedNames = await titles(p); await p.locator('#ee-title').fill('改共享名'); await p.locator('#ee-term').fill('2'); assert.deepEqual(await titles(p), savedNames); await cancel(p); assert.deepEqual(await records(p), saved);
    await whole(p, handwritten.id); await p.locator('#ee-skip-holidays').uncheck();
    await byId(p, handwritten.id, 'remark').locator('..').locator('summary').click(); await byId(p, handwritten.id, 'remark').waitFor({ state: 'visible' });
    await p.waitForFunction(id => !document.querySelector(`#ee-sessions [data-session-id="${id}"] textarea`).disabled, handwritten.id);
    await p.locator('#ee-regen').click(); assert.equal(await byId(p, handwritten.id, 'remark').inputValue(), 'PRIVATE PHASE 2'); await save(p); assert.deepEqual(stable(await records(p)), stable(saved));
    await whole(p, first.id); await p.locator('#ee-skip-holidays').uncheck(); await p.locator('#ee-add-session').click();
    assert.deepEqual((await titles(p)).slice(-2), ['古文 L2・2期・1節 2/4', '古文 L2・2期・2節 2/4']); assert.deepEqual((await dates(p)).slice(-2), ['2026-12-05', '2026-12-04']); await save(p);
    const added = await records(p); assert.deepEqual(stable(added.filter(e => saved.some(old => old.id === e.id))), stable(saved)); assert.ok(added.filter(e => e.lessonIdentity.lessonNo === 6).every(e => e.remark === ''));
    await whole(p, first.id); await p.locator('#ee-lessons-per-term').fill('5'); const fixedTitles = await titles(p), fixedDates = await dates(p);
    for (const selector of ['#ee-add-session', '#ee-regen']) { await p.locator(selector).click(); assert.match(await p.locator('#ee-error').innerText(), /期數與全域課堂識別資料不符/); assert.deepEqual(await titles(p), fixedTitles); assert.deepEqual(await dates(p), fixedDates); assert.deepEqual(await records(p), added); }
    await save(p); assert.deepEqual(stable(await records(p)), stable(added));
    pass('cross-phase save/reopen/regen/add ordinals 4/5/6 keep IDs/dates/phase/handwritten titles/private notes; changing n blocks inconsistent auto identities but manual direct save remains available');

    await p.evaluate(() => { const naming = { mode: 'classical', startNo: 1, term: 1, parts: 2, lessonsPerTerm: 4, restartPerTerm: true }; const base = { seriesId: 'partial-reset', seriesTitle: '古文', type: 'Course', venues: ['2F'], startTime: '19:00', endTime: '20:30', naming, hasRemark: false, updated: 'v1' }; saveIlabTestEvents([
      { ...base, id: 'shown', title: '古文 L1・1期・1節', date: '2026-11-21', endDate: '2026-11-21' },
      { ...base, id: 'hidden-a', title: '古文 L4・2期・1節', date: '2028-11-18', endDate: '2028-11-18', remark: 'PRIVATE UNSEEN RESET', hasRemark: true },
      { ...base, id: 'hidden-b', title: '古文 L4・2期・2節', date: '2028-11-19', endDate: '2028-11-19' }]); feedEvents = feedEvents.filter(e => e.id === 'shown'); });
    const partial = await records(p); await whole(p, 'shown'); await p.locator('#ee-skip-holidays').uncheck(); await p.locator('#ee-add-session').click();
    assert.deepEqual((await titles(p)).slice(-2), ['古文 L1・3期・1節 1/4', '古文 L1・3期・2節 1/4']); assert.deepEqual((await dates(p)).slice(-2), ['2028-11-25', '2028-11-26']); await save(p);
    const complete = await records(p); assert.deepEqual(stable(complete.filter(e => partial.some(old => old.id === e.id))), stable(partial.map(e => e.id === 'shown' ? { ...e, title: '古文 L1・1期・1節 1/4' } : e)));
    assert.deepEqual(complete.filter(e => e.lessonIdentity?.lessonNo === 9).map(e => e.lessonIdentity.offering).sort(), [1, 2]);
    pass('explicit saved reset marker lifts local parsed names outside Feed to global L8; next full phase3 L1 ordinal9 advances unseen anchors and preserves private note');

    await p.evaluate(() => { feedEvents = feedEvents.filter(e => e.id === 'shown'); });
    await whole(p, 'shown'); const beforeCollision = await records(p), collisionTitles = await titles(p), collisionDates = await dates(p);
    await p.locator('#ee-count').fill('9'); await p.locator('#ee-skip-holidays').uncheck(); await p.locator('#ee-regen').click();
    assert.match(await p.locator('#ee-error').innerText(), /日期範圍外.*識別資料重複/);
    assert.deepEqual(await titles(p), collisionTitles); assert.deepEqual(await dates(p), collisionDates); assert.deepEqual(await records(p), beforeCollision); await cancel(p);
    pass('reset regen cannot allocate a new ID for any unseen saved phase/L/session identity; full-series collision blocks before dates/rows/private notes change');

    for (const problem of ['unknown', 'duplicate', 'unmarked']) {
      await p.evaluate(problem => { const naming = { mode: 'classical', startNo: 1, term: 1, parts: 2, lessonsPerTerm: 4, restartPerTerm: true }; const base = { seriesId: 'fail', seriesTitle: '古文', type: 'Course', venues: ['2F'], startTime: '19:00', endTime: '20:30', naming, hasRemark: false, updated: 'v1' }; saveIlabTestEvents([
        { ...base, id: 'fail-a', title: problem === 'unknown' ? '沒有身份的手寫堂名' : problem === 'unmarked' ? '古文 L1・2期・1節' : '自訂 A', date: '2026-11-21', endDate: '2026-11-21', ...(problem === 'duplicate' ? { lessonIdentity: { lessonNo: 1, term: 1, offering: 1 } } : {}), ...(problem === 'unmarked' ? { naming: { ...naming, restartPerTerm: false } } : {}), remark: 'PRIVATE FAIL CLOSED', hasRemark: true },
        { ...base, id: 'fail-b', title: '古文 L1・1期・2節', date: '2026-11-22', endDate: '2026-11-22', ...(problem === 'duplicate' ? { lessonIdentity: { lessonNo: 1, term: 1, offering: 1 } } : {}) }]); }, problem);
      await whole(p, 'fail-b');
      if (problem === 'unmarked') await p.locator('#ee-naming-mode').selectOption('classical');
      const snap = await records(p), names = await titles(p), ds = await dates(p);
      for (const selector of ['#ee-add-session', '#ee-regen']) { await p.locator(selector).click(); assert.match(await p.locator('#ee-error').innerText(), /識別資料/); assert.deepEqual(await titles(p), names); assert.deepEqual(await dates(p), ds); assert.deepEqual(await records(p), snap); }
      await cancel(p); assert.deepEqual(await records(p), snap);
    }
    pass('unknown/duplicate saved identities block automatic add/regen; unmarked legacy local-looking titles never lifted under the current reset setting');

    await p.evaluate(() => { const naming = { mode: 'classical', startNo: 18, term: 5, parts: 2, lessonsPerTerm: 4 }; const base = { seriesId: 'old-cumulative', seriesTitle: '古文', type: 'Course', venues: ['2F'], startTime: '19:00', endTime: '20:30', naming, hasRemark: false, updated: 'v1' }; saveIlabTestEvents([
      { ...base, id: 'old-a', title: '古文 L18・5期・A場', date: '2026-11-21', endDate: '2026-11-21', lessonIdentity: { lessonNo: 18, term: 5, offering: 1 } },
      { ...base, id: 'old-b', title: '古文 L18・5期・B場', date: '2026-11-22', endDate: '2026-11-22', lessonIdentity: { lessonNo: 18, term: 5, offering: 2 } }]); });
    const legacy = await records(p); await whole(p, 'old-a'); assert.equal(await p.locator('#ee-naming-mode').inputValue(), 'classical-continuous'); assert.equal(await p.locator('#ee-start-no').inputValue(), '18'); assert.equal(await p.locator('#ee-start-no').getAttribute('max'), '9999');
    await p.locator('#ee-naming-mode').selectOption('classical'); assert.equal(await p.locator('#ee-start-no').inputValue(), '2'); assert.equal(await p.locator('#ee-term').inputValue(), '5'); assert.deepEqual(await titles(p), legacy.map(e => `${e.title} 2/4`));
    await p.locator('#ee-add-session').click(); assert.deepEqual((await titles(p)).slice(-2), ['古文 L3・5期・1節 3/4', '古文 L3・5期・2節 3/4']); await cancel(p); assert.deepEqual(await records(p), legacy);
    await whole(p, 'old-a'); assert.equal(await p.locator('#ee-naming-mode').inputValue(), 'classical-continuous'); assert.equal(await p.locator('#ee-start-no').inputValue(), '18'); await cancel(p);
    await p.evaluate(() => saveIlabTestEvents([{ id: 'ordinary', title: '原有單次講座名稱', type: 'Course', date: '2026-11-21', endDate: '2026-11-21', startTime: '19:00', endTime: '20:30', venues: ['2F'], remark: 'PRIVATE ORIGINAL SINGLE', hasRemark: true, updated: 'v1' }]));
    await whole(p, 'ordinary'); await p.locator('#ee-naming-mode').selectOption('classical'); await p.locator('#ee-start-no').fill('4'); await p.locator('#ee-term').fill('1'); await p.locator('#ee-parts').fill('2'); await p.locator('#ee-count').fill('1'); await p.locator('#ee-first-date').fill('2026-11-21'); await p.locator('#ee-first-date-b').fill('2026-11-20'); await p.locator('#ee-skip-holidays').uncheck(); await p.locator('#ee-regen').click();
    assert.equal((await titles(p))[0], '原有單次講座名稱'); await save(p); const converted = await records(p), original = converted.find(e => e.id === 'ordinary');
    assert.equal(original.title, '原有單次講座名稱'); assert.equal(original.date, '2026-11-21'); assert.equal(original.remark, 'PRIVATE ORIGINAL SINGLE'); assert.deepEqual(original.lessonIdentity, { lessonNo: 4, term: 1, offering: 1 });
    assert.ok(converted.every(e => e.naming.restartPerTerm === true)); assert.equal(converted.filter(e => e.id === 'ordinary').length, 1);
    pass('old cumulative mode/start18 stays selected and unmodified on load/cancel; explicit switch maps local2 retaining phase5; ordinary standalone→reset retains original ID/name/private note');
    assert.equal(t.serviceRequests.length, 0); assert.deepEqual(t.errors, []); await t.context.close();

    for (const width of process.argv.includes('--flows-only') ? [] : [730, 375, 320]) {
      const t = await setup(browser, width), p = t.page; await plan(p, { count: 2 });
      const g = await p.evaluate(() => { const r = e => { const x = e.getBoundingClientRect(); return { x: x.x, y: x.y, right: x.right, width: x.width }; }; const visible = e => e.getClientRects().length; const form = document.getElementById('event-editor-form'); return { font: getComputedStyle(document.querySelector('.event-type-label')).fontSize, fonts: [...document.querySelectorAll('#ee-plan-fields .ee-plan-setting-label,#ee-plan-fields .ee-plan-setting-input,#ee-plan-fields .ee-naming-preview,#ee-sessions .ee-row-input')].filter(visible).map(e => getComputedStyle(e).fontSize), naming: [...document.querySelectorAll('#ee-naming-grid label')].filter(visible).map(r), form: r(form), overflow: form.scrollWidth - form.clientWidth, inputs: [...document.querySelectorAll('#ee-plan-fields input,#ee-plan-fields select,#ee-sessions input')].filter(visible).map(r), dates: [...document.querySelectorAll('#ee-plan-fields input[type="date"],#ee-sessions input[type="date"]')].filter(visible).map(e => ({ width: e.getBoundingClientRect().width, padding: parseFloat(getComputedStyle(e).paddingLeft) + parseFloat(getComputedStyle(e).paddingRight), font: parseFloat(getComputedStyle(e).fontSize) })), explanation: r(document.getElementById('ee-naming-explanation')) }; });
      assert.equal(g.font, width >= 640 ? '14px' : '12px'); assert.ok(g.fonts.every(f => f === g.font)); assert.equal(g.naming.length, 5); assert.ok(g.overflow <= 1, JSON.stringify(g));
      assert.ok(g.inputs.every(i => i.x >= g.form.x - 1 && i.right <= g.form.right + 1), JSON.stringify(g)); assert.ok(g.explanation.right <= g.form.right + 1);
      if (width >= 640) assert.ok(g.naming.every(i => Math.abs(i.y - g.naming[0].y) < 1)); else assert.ok(g.naming.some(i => i.y > g.naming[0].y));
      assert.ok(g.dates.every(d => d.width - d.padding >= d.font * 6.3 + 14), JSON.stringify(g.dates));
      assert.equal(await p.locator('#ee-naming-mode option:checked').innerText(), '古文・重編');
      assert.equal(t.serviceRequests.length, 0); assert.deepEqual(t.errors, []); await t.context.close(); console.log(`PASS reset geometry ${width}: five naming fields, ${g.font}, complete date controls/explanation and no overflow`);
    }
    console.log(`ALL ${cases} reset UI flows + pure contract/identity/capability${process.argv.includes('--flows-only') ? '' : ' + 3 targeted responsive checks'} passed. ZERO LIVE SERVICES/WRITES.`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
