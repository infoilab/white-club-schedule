'use strict';
// Run: node scripts/test-course-row-layout-ui.cjs
// Finite targeted regression only. No HTTP server, production URL, login, commit or push.
// Reuses setup(browser, width): every request is intercepted, CDN assets are local,
// the page origin is .invalid, ILAB_TEST_MODE=true, and saves stay in fixture storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const UI_ROOT = process.env.WHITECLUB_UI_HARNESS || path.resolve(ROOT, '..', 'white-club-ui-tests');
const { chromium } = require(require.resolve('playwright', { paths: [UI_ROOT] }));
const WIDTHS = [1440, 753, 730, 640, 375, 320];
const OUT_JSON = path.join(UI_ROOT, 'course-row-layout-metrics.json');
const TOLERANCE = 1;
const COMMON_LONG = '古文導讀 ClassicalLiterature閱讀與討論'.repeat(10).slice(0, 180);
const COMMON_CHANGED = '古文進階 CloseReading跨文化理解'.repeat(12).slice(0, 180);
const MIXED_LONG = '逐堂手改 古文長篇閱讀EnglishReadingAndDiscussion與文化理解'.repeat(10).slice(0, 198);
const ENGLISH_LONG = 'VeryLongUnbrokenEnglishCourseNameWithoutSpaces'.repeat(6).slice(0, 198);
const NOTE = 'PRIVATE OFFLINE DRAFT 第一堂備註\n只保存於 .invalid fixture，不接觸正式日曆';
const field = (p, i, name) => p.locator(`#ee-sessions [data-row="${i}"] [data-field="${name}"]`);
const byId = (p, id, name) => p.locator(`#ee-sessions [data-session-id="${id}"] [data-field="${name}"]`);
const row = (p, i) => p.locator(`#ee-sessions [data-row="${i}"]`);
const titles = p => p.locator('#ee-sessions [data-field="title"]').evaluateAll(es => es.map(e => e.value));
const records = p => p.evaluate(() => readIlabTestEvents());
const sourceHash = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'index.html'))).digest('hex');

function freshSetup() {
  // The shared harness reads source at require time. Never use an earlier cached HTML
  // snapshot if this test is required/run again after the parent edits index.html.
  const harnessPath = require.resolve(path.join(UI_ROOT, 'test-ui.cjs'));
  delete require.cache[harnessPath];
  return require(harnessPath).setup;
}
async function settle(p) {
  // Two layout frames plus a bounded pause for ResizeObserver/debounced auto-height.
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await p.waitForTimeout(120);
}
async function safety(t) {
  const state = await t.page.evaluate(() => ({
    origin: location.hostname, test: ILAB_TEST_MODE, user: cloudUser, db: cloudDb,
    keys: Object.keys(localStorage)
  }));
  assert.ok(state.origin.endsWith('.invalid'), 'Fixture must remain on .invalid');
  assert.equal(state.test, true, 'Only the rewritten ILAB_TEST_MODE=true fixture may be used');
  assert.equal(state.user, null);
  assert.equal(state.db, null);
  assert.ok(state.keys.every(k => k.startsWith('ilab_test_v1:')), 'Only fixture storage keys are allowed');
  assert.equal(t.serviceRequests.length, 0, 'No live service request may be attempted/forwarded');
  assert.deepEqual(t.errors, [], 'No page runtime errors');
}
async function newPlan(p) {
  await p.evaluate(() => {
    saveIlabTestEvents([]);
    document.getElementById('firebase-first-step-guide')?.classList.add('hidden');
    document.querySelector('body > main').inert = false;
    document.querySelector('body > header').inert = false;
    openEventEditor(null);
  });
  await p.locator('#ee-title').fill('古文');
  await p.locator('[data-booking-mode="plan"]').click();
  await p.locator('#ee-naming-mode').selectOption('classical');
  await p.locator('#ee-start-no').fill('1');
  await p.locator('#ee-term').fill('1');
  await p.locator('#ee-lessons-per-term').fill('4');
  await p.locator('#ee-parts').fill('2');
  await p.locator('#ee-first-date').fill('2026-11-21');
  await p.locator('#ee-first-date-b').fill('2026-11-22');
  await p.locator('#ee-first-start').fill('19:00');
  await p.locator('#ee-first-end').fill('20:30');
  await p.locator('#ee-count').fill('2');
  await p.locator('#ee-skip-holidays').uncheck();
  await p.locator('#ee-regen').click();
  await settle(p);
  assert.deepEqual(await titles(p), ['古文 L1・1期・1節', '古文 L1・1期・2節', '古文 L2・1期・1節', '古文 L2・1期・2節']);
  assert.equal(await p.locator('#ee-error').isVisible(), false);
}
async function values(p) {
  return p.locator('#ee-sessions .ee-session-row').evaluateAll(es => es.map(e => {
    const value = name => e.querySelector(`[data-field="${name}"]`)?.value ?? null;
    return { title: value('title'), date: value('date'), startTime: value('startTime'), endTime: value('endTime'), remark: value('remark') };
  }));
}
async function measure(p, width, phase) {
  const result = await p.evaluate(() => {
    const rect = e => {
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, cy: (r.top + r.bottom) / 2 };
    };
    const visible = e => {
      if (!e || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return false;
      // Chromium can retain layout rectangles for closed <details> descendants.
      // They are not painted controls; only its summary is visible while closed.
      const details = e.closest('details');
      return !details || details.open || !!e.closest('summary');
    };
    const num = x => parseFloat(x) || 0;
    const font = e => {
      const s = getComputedStyle(e);
      return { family: s.fontFamily, size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight };
    };
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const dateCapacity = e => {
      const s = getComputedStyle(e), picker = getComputedStyle(e, '::-webkit-calendar-picker-indicator');
      ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const [y, m, d] = e.value.split('-').map(Number);
      const locale = navigator.language || 'en-US';
      const localDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
      // Also reserve enough for the ISO alternative; native widgets can vary by OS locale.
      const textWidth = Math.max(...[localDate, e.value, '12/31/2026', '31/12/2026'].map(t => ctx.measureText(t).width));
      const padding = num(s.paddingLeft) + num(s.paddingRight);
      const border = num(s.borderLeftWidth) + num(s.borderRightWidth);
      const rawPicker = num(picker.width);
      // Chromium sometimes exposes the input's dimensions for this native pseudo.
      // The shared row CSS pins its indicator to 12px; use that fallback, not input width.
      const indicator = rawPicker >= 8 && rawPicker <= 32 ? rawPicker : 12;
      const nativeSegmentAllowance = 6; // inter-segment/picker breathing room, not a smaller font
      return { locale, localDate, textWidth, padding, border, indicator, required: textWidth + padding + border + indicator + nativeSegmentAllowance, actual: rect(e).width };
    };
    const rows = [...document.querySelectorAll('#ee-sessions .ee-session-row')].map(e => {
      const title = e.querySelector('[data-field="title"]');
      const date = e.querySelector('[data-field="date"]');
      const start = e.querySelector('[data-field="startTime"]');
      const end = e.querySelector('[data-field="endTime"]');
      const note = e.querySelector('details');
      // Compare leaf controls, never nested container/child boxes (which overlap by design).
      const leaves = [...e.querySelectorAll('[data-field="title"],[data-field="date"],[data-field="startTime"],[data-field="endTime"],.ee-row-weekday,.ee-row-dash,summary,[data-remove],[data-field="remark"],[data-note-status]')].filter(visible);
      return {
        index: Number(e.dataset.row), box: rect(e), overflowX: e.scrollWidth - e.clientWidth,
        title: { ...rect(title), value: title.value, tag: title.tagName, rows: title.rows, maxLength: title.maxLength, overflowX: title.scrollWidth - title.clientWidth, overflowY: title.scrollHeight - title.clientHeight, font: font(title) },
        date: { ...rect(date), value: date.value, type: date.type, font: font(date), capacity: dateCapacity(date) },
        times: [start, end].filter(visible).map(x => ({ ...rect(x), value: x.value, font: font(x) })),
        note: { open: note.open, ...rect(note), summary: rect(note.querySelector('summary')) },
        leaves: leaves.map(x => ({ name: x.dataset.field || x.getAttribute('aria-label') || x.className || x.tagName, ...rect(x) }))
      };
    });
    const form = document.getElementById('event-editor-form');
    return { rows, form: rect(form), overflowX: form.scrollWidth - form.clientWidth, referenceFont: getComputedStyle(document.querySelector('.event-type-label')).fontSize };
  });
  return { width, phase, ...result };
}
function checkGeometry(g, allDay = false) {
  const context = `${g.width}px ${g.phase}`;
  assert.ok(g.rows.length > 0, `${context}: session rows exist`);
  assert.ok(g.overflowX <= TOLERANCE, `${context}: form overflow ${g.overflowX}px`);
  assert.equal(g.referenceFont, g.width >= 640 ? '14px' : '12px', `${context}: unchanged responsive font size`);
  for (const r of g.rows) {
    const label = `${context} row ${r.index}`;
    assert.equal(r.title.tag, 'TEXTAREA', `${label}: title must wrap in textarea, not truncated input`);
    assert.equal(r.title.rows, 1, `${label}: textarea starts with rows=1`);
    assert.equal(r.title.maxLength, 200, `${label}: preserve maxlength=200`);
    assert.ok(r.title.overflowX <= TOLERANCE, `${label}: title horizontal overflow ${r.title.overflowX}px`);
    assert.ok(r.title.overflowY <= TOLERANCE, `${label}: title vertical overflow ${r.title.overflowY}px`);
    assert.ok(r.overflowX <= TOLERANCE, `${label}: row overflow ${r.overflowX}px`);
    assert.equal(r.date.type, 'date', `${label}: retain native date input`);
    assert.match(r.date.value, /^\d{4}-\d{2}-\d{2}$/, `${label}: complete yyyy-mm-dd value`);
    assert.ok(r.date.capacity.actual + TOLERANCE >= r.date.capacity.required, `${label}: full local date + padding/border/picker need ${r.date.capacity.required.toFixed(2)}px, got ${r.date.capacity.actual.toFixed(2)}px`);
    assert.equal(r.title.font.size, g.referenceFont, `${label}: title font not shrunk to fit`);
    for (const c of [r.date, ...r.times]) assert.deepEqual(c.font, r.title.font, `${label}: title/date/time share family, size, weight and line-height`);
    assert.equal(r.times.length, allDay ? 0 : 2, `${label}: correct all-day/time controls`);
    for (const c of r.leaves) {
      assert.ok(c.left >= r.box.left - TOLERANCE && c.right <= r.box.right + TOLERANCE, `${label}: ${c.name} outside row horizontally`);
      assert.ok(c.top >= r.box.top - TOLERANCE && c.bottom <= r.box.bottom + TOLERANCE, `${label}: ${c.name} outside row vertically`);
      assert.ok(c.left >= g.form.left - TOLERANCE && c.right <= g.form.right + TOLERANCE, `${label}: ${c.name} outside form`);
    }
    for (let i = 0; i < r.leaves.length; i++) for (let j = i + 1; j < r.leaves.length; j++) {
      const a = r.leaves[i], b = r.leaves[j];
      const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      assert.ok(overlapX <= TOLERANCE || overlapY <= TOLERANCE, `${label}: ${a.name} overlaps ${b.name} (${overlapX.toFixed(2)} x ${overlapY.toFixed(2)}px)`);
    }
    if (g.width >= 640) {
      // Grid items are centred: a multi-line title has a different top, but is still
      // in the same grid row. Compare centre-lines, not top edges.
      for (const c of [r.date, ...r.times]) assert.ok(Math.abs(c.cy - r.title.cy) <= TOLERANCE, `${label}: desktop title/date/time should stay in the same row`);
    } else {
      assert.ok(r.date.top >= r.title.bottom - TOLERANCE, `${label}: narrow-phone date wraps below full title`);
      if (!allDay) assert.ok(r.times.every(c => c.top >= r.date.bottom - TOLERANCE), `${label}: narrow-phone time wraps below date`);
    }
    if (r.note.open) assert.ok(r.note.summary.top >= Math.max(r.title.bottom, r.date.bottom, ...r.times.map(c => c.bottom)) - TOLERANCE, `${label}: expanded notes below title/date/time`);
  }
  for (let i = 1; i < g.rows.length; i++) assert.ok(g.rows[i].box.top >= g.rows[i - 1].box.bottom - TOLERANCE, `${context}: adjacent rows must not overlap`);
}
function shortMetric(g) {
  return { width: g.width, phase: g.phase, formOverflow: g.overflowX, rows: g.rows.map(r => ({
    index: r.index, titleLength: r.title.value.length, titleWidth: r.title.width, titleHeight: r.title.height,
    titleOverflow: [r.title.overflowX, r.title.overflowY], rowOverflow: r.overflowX,
    dateValue: r.date.value, dateWidth: r.date.width, dateRequired: Number(r.date.capacity.required.toFixed(2)),
    localDate: r.date.capacity.localDate, font: r.title.font.size, sameRowOffset: Number(Math.abs(r.date.cy - r.title.cy).toFixed(2)),
    times: r.times.map(t => t.value), notesOpen: r.note.open
  })) };
}
async function snapshot(p, width) {
  if (width !== 753 && width !== 320) return;
  await row(p, 0).scrollIntoViewIfNeeded();
  await settle(p);
  await p.screenshot({ path: path.join(UI_ROOT, `course-row-${width}.png`), fullPage: false });
}
async function localSaveReopen(t) {
  const p = t.page;
  await safety(t); // Mandatory guard immediately before the only test save.
  const expected = await values(p);
  await p.locator('#ee-save').click();
  await p.locator('#modal-event-editor').waitFor({ state: 'hidden' });
  const saved = await records(p);
  assert.equal(saved.length, expected.length, 'Fixture save persists all four sessions');
  const handwritten = saved.find(e => e.title === MIXED_LONG);
  assert.ok(handwritten, 'Fixture save retains the complete manual name');
  const noted = saved.find(e => e.remark === NOTE);
  assert.ok(noted, 'Fixture save retains the private per-session note');
  assert.equal(noted.date, '2026-12-12');
  assert.equal(noted.startTime, '18:35');
  assert.equal(noted.endTime, '20:05');
  // A reload is still served by the all-request intercepted .invalid fixture.
  await p.reload({ waitUntil: 'networkidle' });
  await safety(t);
  await p.evaluate(id => {
    document.getElementById('firebase-first-step-guide')?.classList.add('hidden');
    document.querySelector('body > main').inert = false;
    document.querySelector('body > header').inert = false;
    const ev = feedEvents.find(e => e.id === id) || readIlabTestEvents().find(e => e.id === id);
    if (!ev) throw new Error('Saved fixture event missing after reload');
    openEventEditor(ev);
  }, handwritten.id);
  await p.locator('input[name="ee-scope"][value="series"]').locator('..').click();
  await settle(p);
  for (const old of saved) {
    assert.equal(await byId(p, old.id, 'title').inputValue(), old.title, 'Reload/reopen retains full title by ID');
    assert.equal(await byId(p, old.id, 'date').inputValue(), old.date, 'Reload/reopen retains date by ID');
    assert.equal(await byId(p, old.id, 'startTime').inputValue(), old.startTime);
    assert.equal(await byId(p, old.id, 'endTime').inputValue(), old.endTime);
  }
  await p.locator(`#ee-sessions [data-session-id="${noted.id}"] summary`).click();
  await byId(p, noted.id, 'remark').waitFor({ state: 'visible' });
  await p.waitForFunction(id => !document.querySelector(`#ee-sessions [data-session-id="${id}"] [data-field="remark"]`).disabled, noted.id);
  assert.equal(await byId(p, noted.id, 'remark').inputValue(), NOTE);
  const fixed = await titles(p);
  await p.locator('#ee-title').fill('重開後共用名稱不可覆蓋已保存堂名');
  assert.deepEqual(await titles(p), fixed, 'Already-saved names remain fixed after common rename');
  return { sessions: saved.length, manualTitleLength: handwritten.title.length, date: noted.date, times: [noted.startTime, noted.endTime], privateNotePreserved: true, reload: true };
}

async function main() {
  fs.mkdirSync(UI_ROOT, { recursive: true });
  const report = { widths: WIDTHS, sourceSha256: sourceHash(), status: 'running', metrics: [], checks: [], failures: [], screenshots: [753, 320].map(w => path.join(UI_ROOT, `course-row-${w}.png`)), network: 'All requests intercepted; .invalid fixture only; no production writes' };
  const setup = freshSetup();
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    for (const width of WIDTHS) {
      let t;
      try {
        t = await setup(browser, width);
        const p = t.page;
        p.setDefaultTimeout(7000);
        p.setDefaultNavigationTimeout(12000);
        p.on('dialog', d => d.accept());
        await safety(t);
        await newPlan(p);
        const ordinary = await measure(p, width, 'ordinary-classical');
        report.metrics.push(shortMetric(ordinary));
        checkGeometry(ordinary);

        await p.locator('#ee-title').fill(COMMON_LONG);
        await settle(p);
        assert.equal(await field(p, 0, 'title').inputValue(), `${COMMON_LONG} L1・1期・1節`, 'Common courseTitle updates auto names');
        const autoLong = await measure(p, width, 'common-title-auto-height');
        report.metrics.push(shortMetric(autoLong));
        checkGeometry(autoLong);
        assert.ok(autoLong.rows[0].title.height > ordinary.rows[0].title.height + TOLERANCE, `${width}px: long auto-name grows without manual input in row`);

        await field(p, 1, 'title').fill(MIXED_LONG);
        await field(p, 2, 'title').fill(ENGLISH_LONG);
        await p.locator('#ee-title').fill(COMMON_CHANGED);
        await settle(p);
        assert.equal(await field(p, 1, 'title').inputValue(), MIXED_LONG, 'Common rename cannot overwrite mixed manual title');
        assert.equal(await field(p, 2, 'title').inputValue(), ENGLISH_LONG, 'Common rename cannot overwrite unbroken English manual title');
        assert.equal(await field(p, 0, 'title').inputValue(), `${COMMON_CHANGED} L1・1期・1節`);
        await field(p, 1, 'title').fill('');
        await field(p, 1, 'title').blur();
        await settle(p);
        assert.equal(await field(p, 1, 'title').inputValue(), `${COMMON_CHANGED} L1・1期・2節`, 'Clearing a NEW row and blurring restores its auto-name');
        await field(p, 1, 'title').fill(MIXED_LONG);
        await settle(p);
        const long = await measure(p, width, '198-char-mixed-and-unbroken-English');
        report.metrics.push(shortMetric(long));
        await snapshot(p, width);
        checkGeometry(long);

        await row(p, 0).locator('summary').click();
        await field(p, 0, 'remark').waitFor({ state: 'visible' });
        await field(p, 0, 'remark').fill(NOTE);
        await settle(p);
        const opened = await measure(p, width, 'notes-open');
        report.metrics.push(shortMetric(opened));
        checkGeometry(opened);
        const noteValues = await values(p);
        await row(p, 0).locator('summary').click();
        await field(p, 0, 'remark').waitFor({ state: 'hidden' });
        assert.deepEqual(await values(p), noteValues, 'Closing notes retains draft/title/date/time');
        await row(p, 0).locator('summary').click();
        await field(p, 0, 'remark').waitFor({ state: 'visible' });
        assert.equal(await field(p, 0, 'remark').inputValue(), NOTE, 'Reopening notes retains draft');
        await row(p, 0).locator('summary').click();
        await settle(p);

        await field(p, 0, 'date').fill('2026-12-12');
        await field(p, 0, 'startTime').fill('18:35');
        await field(p, 0, 'endTime').fill('20:05');
        const beforeResize = await values(p);
        const alternateWidth = width === 320 ? 1440 : 320;
        await p.setViewportSize({ width: alternateWidth, height: 1000 });
        await settle(p);
        assert.deepEqual(await values(p), beforeResize, 'Viewport change never changes values');
        const resized = await measure(p, alternateWidth, `resized-from-${width}`);
        report.metrics.push(shortMetric(resized));
        checkGeometry(resized);
        await p.setViewportSize({ width, height: 1000 });
        await settle(p);
        assert.deepEqual(await values(p), beforeResize, 'Returning viewport never changes values');
        const restored = await measure(p, width, 'viewport-restored');
        report.metrics.push(shortMetric(restored));
        checkGeometry(restored);
        for (let i = 0; i < long.rows.length; i++) assert.ok(Math.abs(restored.rows[i].title.height - long.rows[i].title.height) <= TOLERANCE, 'Auto-height recalculates back to original dimensions');

        await p.locator('#ee-plan-allday').check();
        await settle(p);
        const allDayValues = await values(p);
        assert.deepEqual(allDayValues.map(({ title, date, remark }) => ({ title, date, remark })), beforeResize.map(({ title, date, remark }) => ({ title, date, remark })), 'All-day toggle retains titles/dates/notes');
        const allDay = await measure(p, width, 'all-day');
        report.metrics.push(shortMetric(allDay));
        checkGeometry(allDay, true);
        await p.locator('#ee-plan-allday').uncheck();
        await settle(p);
        assert.deepEqual(await values(p), beforeResize, 'Returning from all-day retains original time drafts too');
        const timed = await measure(p, width, 'time-mode-restored');
        report.metrics.push(shortMetric(timed));
        checkGeometry(timed);
        if (width === 1440) {
          report.localSaveReopen = await localSaveReopen(t);
          const reopened = await measure(p, width, 'fixture-saved-reloaded-reopened');
          report.metrics.push(shortMetric(reopened));
          checkGeometry(reopened);
        }
        await safety(t);
        report.checks.push({ width, status: 'passed', scopes: 'ordinary/auto/mixed/unbroken; clear+blur; fonts/date-capacity/containment/no-overlap; notes; resize; all-day' });
        console.log(`PASS ${width}px: full course titles/date, same fonts, non-overlap, notes, responsive auto-height and all-day (offline only)`);
      } catch (error) {
        report.failures.push({ width, message: error.message });
        if (t) {
          try { await snapshot(t.page, width); } catch (captureError) { report.failures.push({ width, screenshot: captureError.message }); }
        }
        console.error(`FAIL ${width}px: ${error.message}`);
      } finally {
        if (t) {
          try { await safety(t); } catch (error) { report.failures.push({ width, safety: error.message }); }
          await t.context.close();
        }
      }
    }
    report.sourceUnchangedDuringRun = sourceHash() === report.sourceSha256;
    if (!report.sourceUnchangedDuringRun) report.failures.push({ source: 'index.html changed during this run; rerun once parent source is stable (fresh harness source is loaded on each invocation).' });
  } finally {
    await browser.close();
    report.status = report.failures.length ? 'failed' : 'passed';
    fs.writeFileSync(OUT_JSON, JSON.stringify(report, null, 2) + '\n');
  }
  console.log(`Targeted course-row result: ${report.status}; metrics: ${OUT_JSON}; ZERO LIVE SERVICES/WRITES.`);
  if (report.failures.length) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main };
