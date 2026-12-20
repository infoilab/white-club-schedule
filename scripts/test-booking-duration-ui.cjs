#!/usr/bin/env node
'use strict';
/**
 * Finite, fully offline regression for the REAL booking editor in index.html.
 * Run: node scripts/test-booking-duration-ui.cjs
 * Optional: WHITECLUB_UI_HARNESS=/home/ubuntu/white-club-ui-tests node scripts/test-booking-duration-ui.cjs
 * Requires jsdom@26.1.0 in the external harness, never in this repository.
 * Only normalizeCourseNaming -> openAttentionModal is evaluated, as in the
 * existing course-schedule UI harness. No browser, HTTP server, SDK, real
 * calendar, storage, fixture import, commit, or push is used. All data is synthetic.
 * Input and change are dispatched SEPARATELY, so either missing listener fails.
 * Save assertions inspect real form-submit payloads captured in memory, not just
 * visible fields. Existing Titanic missing-end display logic is outside this slice
 * and is intentionally neither replaced nor evaluated by this test.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const UI_ROOT = process.env.WHITECLUB_UI_HARNESS || path.resolve(ROOT, '..', 'white-club-ui-tests');
let JSDOM, VirtualConsole, ResourceLoader, dependencyPath;
try {
  dependencyPath = require.resolve('jsdom', { paths: [UI_ROOT] });
  ({ JSDOM, VirtualConsole, ResourceLoader } = require(dependencyPath));
  const version = require(require.resolve('jsdom/package.json', { paths: [UI_ROOT] })).version;
  assert.equal(version, '26.1.0', 'This offline harness expects jsdom@26.1.0');
} catch (error) {
  console.error(`Cannot resolve jsdom@26.1.0 from ${UI_ROOT}. Set WHITECLUB_UI_HARNESS to the external harness directory; do not install node_modules in this repository.\n${error.stack}`);
  process.exit(1);
}
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const begin = html.indexOf('    function normalizeCourseNaming(');
const finish = html.indexOf('    function openAttentionModal(', begin);
assert.ok(begin >= 0 && finish > begin, 'Cannot locate the real course helper/editor source boundaries');
const editorSource = html.slice(begin, finish);
assert.ok(!editorSource.includes('<script src='), 'The evaluated slice must not contain external scripts');
const sourceHash = crypto.createHash('sha256').update(html).digest('hex');
const FIXED_NOW = '2026-12-09T08:00:00Z';
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const addDays = (date, count) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const totals = { passed: 0, failed: 0, writes: 0, namingReads: 0, networkAttempts: 0, storageAttempts: 0 };

function createHarness() {
  const errors = [], network = [], storage = [], reads = [], writes = [], toasts = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  class OfflineResources extends ResourceLoader {
    fetch(url) { network.push(`resource:${url}`); throw new Error(`OFFLINE: resource blocked: ${url}`); }
  }
  const dom = new JSDOM('<!doctype html><html><head></head><body><main></main></body></html>', {
    url: 'https://whiteclub-booking-duration.invalid/', runScripts: 'outside-only',
    resources: new OfflineResources(), virtualConsole, pretendToBeVisual: true
  });
  const w = dom.window;
  const NativeDate = w.Date;
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
    static now() { return NativeDate.parse(FIXED_NOW); }
  }
  w.Date = FixedDate;
  const blocked = kind => (...args) => {
    network.push(`${kind}:${String(args[0] || '')}`);
    throw new Error(`OFFLINE: ${kind} is forbidden`);
  };
  w.fetch = blocked('fetch');
  w.XMLHttpRequest = blocked('XMLHttpRequest');
  w.WebSocket = blocked('WebSocket');
  w.EventSource = blocked('EventSource');
  w.open = blocked('window.open');
  w.navigator.sendBeacon = blocked('sendBeacon');
  for (const method of ['setItem', 'removeItem', 'clear']) {
    w.Storage.prototype[method] = (...args) => {
      storage.push(`${method}:${String(args[0] || '')}`);
      throw new Error(`OFFLINE: storage mutation ${method} is forbidden`);
    };
  }
  w.addEventListener('error', e => { errors.push(e.error || new Error(e.message)); e.preventDefault(); });
  w.addEventListener('unhandledrejection', e => { errors.push(e.reason); e.preventDefault(); });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  const parseYMD = date => new w.Date(`${date}T00:00:00Z`);
  const formatDateYMD = date => Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  Object.assign(w, {
    ILAB_TEST_MODE: true, FORMAL_FEED: false,
    EVENT_TYPES: [{ key: 'Course', label: '課程', hex: '#2563eb' }, { key: 'Workshop', label: '工作坊', hex: '#7c3aed' }],
    VENUES: [{ key: '2F', code: '2F', label: '2/F' }], DEFAULT_VENUE: '2F',
    HK_HOLIDAYS: { '2026-12-25': 'Christmas' },
    currentStartDate: parseYMD('2026-12-07'), feedEvents: [],
    feedBridgeCapabilities: { courseNaming: true, courseOfferings: true, courseTermNumbering: true, convertToSeries: true },
    formatDateYMD, parseYMD, addDaysYMD: addDays,
    getWeekDayName: date => ['日', '一', '二', '三', '四', '五', '六'][date.getUTCDay()],
    escapeHtml: value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    getTypeStyle: event => ({ key: event.type || 'Course', badgeText: '#fff' }),
    eventVenues: event => event.venues || ['2F'], safeGoogleLink: value => value,
    stripSessionNo: title => String(title || '').replace(/\s+L\d+(?:[・（(].*)?$/, '').trim(),
    seriesSessions: id => w.feedEvents.filter(e => e.seriesId === id).sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime)),
    showToast: message => toasts.push(message),
    fetchCalendarFeed: async () => ({ ok: true }),
    deleteFeedEvent: blocked('unexpected deleteFeedEvent'),
    loadRemark: async () => '',
    openFeedModal: (id, contents) => {
      let modal = w.document.getElementById(id);
      if (!modal) { modal = w.document.createElement('div'); modal.id = id; w.document.body.append(modal); }
      modal.className = ''; modal.innerHTML = contents;
      modal.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => w.closeFeedModal(id)));
    },
    closeFeedModal: id => w.document.getElementById(id)?.classList.add('hidden'),
    confirm: () => true,
    sendCalendarWrite: async payload => {
      if (payload.action === 'getSeriesNaming') {
        reads.push(clone(payload));
        return { ok: true, events: clone(w.feedEvents) };
      }
      assert.ok(['create', 'update', 'saveSeries'].includes(payload.action), `Unexpected write action: ${payload.action}`);
      writes.push(clone(payload));
      return { ok: true };
    }
  });
  w.eval(`${editorSource}\n//# sourceURL=whiteclub-booking-duration-offline.js`);
  const h = {
    w, dom, errors, network, storage, reads, writes,
    node(selector) { const node = w.document.querySelector(selector); assert.ok(node, `Missing DOM control: ${selector}`); return node; },
    value(selector) { return h.node(selector).value; },
    click(selector) { const node = h.node(selector); node.click(); return node; },
    event(selector, value, type = 'input') {
      const node = h.node(selector);
      node.value = String(value);
      node.dispatchEvent(new w.Event(type, { bubbles: true }));
      return node;
    },
    checkbox(selector, checked) { const node = h.node(selector); if (node.checked !== checked) node.click(); assert.equal(node.checked, checked); },
    rows() {
      return Array.from(h.node('#ee-sessions').querySelectorAll('.ee-session-row'), row => {
        const val = field => row.querySelector(`[data-field="${field}"]`)?.value ?? '';
        return { id: row.dataset.sessionId || null, date: val('date'), title: val('title'), startTime: val('startTime'), endTime: val('endTime') };
      });
    },
    field(index, field) { return `#ee-sessions [data-row="${index}"] [data-field="${field}"]`; },
    seed(events) { w.feedEvents = clone(events); },
    async settle() { await nextTurn(); await nextTurn(); },
    async until(predicate, message) {
      for (let i = 0; i < 40; i++) { if (predicate()) return; await nextTurn(); }
      assert.ok(predicate(), message || 'DOM operation did not settle within the bounded offline wait');
    },
    async newPlan() {
      w.openEventEditor(null);
      h.event('#ee-title', 'OFFLINE Synthetic Duration Course');
      h.click('[data-booking-mode="plan"]');
      h.event('#ee-first-date', '2026-12-12');
      h.event('#ee-count', '3');
      h.checkbox('#ee-skip-holidays', false);
      await h.settle();
    },
    async regen() { h.click('#ee-regen'); await h.until(() => !h.node('#ee-regen').disabled); await h.settle(); },
    async save() {
      h.node('#event-editor-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
      await h.settle();
    },
    saved(action) {
      assert.equal(writes.length, 1, 'Exactly one explicit submit must be captured');
      assert.equal(writes[0].action, action);
      assert.equal(h.node('#modal-event-editor').classList.contains('hidden'), true, 'Successful submit closes editor');
      return writes[0];
    },
    invalidSave() {
      assert.equal(writes.length, 0, 'Invalid same-day times must not produce a write');
      const error = h.node('#ee-error');
      assert.equal(error.classList.contains('hidden'), false, 'Validation error must be visible');
      assert.match(error.textContent, /結束時間要遲過開始時間/);
    },
    safety() {
      assert.equal(w.location.hostname, 'whiteclub-booking-duration.invalid');
      assert.equal(w.ILAB_TEST_MODE, true);
      assert.equal(w.document.querySelectorAll('script, iframe, link[src], link[rel="stylesheet"]').length, 0);
      assert.equal(w.firebase, undefined, 'Firebase SDK must not initialize');
      assert.equal(w.localStorage.length, 0);
      assert.equal(w.sessionStorage.length, 0);
      assert.deepEqual(storage, [], 'Zero storage mutations, including blocked attempts');
      assert.deepEqual(network, [], 'Zero network attempts, including blocked attempts');
      assert.deepEqual(errors.map(e => String(e?.stack || e)), [], 'No jsdom/page runtime errors');
    },
    dispose() {
      totals.writes += writes.length; totals.namingReads += reads.length;
      totals.networkAttempts += network.length; totals.storageAttempts += storage.length;
      dom.window.close();
    }
  };
  return h;
}
async function fixture(fn) {
  const h = createHarness();
  try { await fn(h); h.safety(); }
  finally { h.dispose(); }
}
function syntheticEvent(overrides = {}) {
  return { id: 'offline-duration-event', title: 'OFFLINE Explicit Duration', date: '2026-12-12', endDate: '2026-12-12',
    startTime: '15:00', endTime: '17:45', allDay: false, type: 'Workshop', venues: ['2F'],
    hasRemark: false, updated: 'offline-version-1', ...overrides };
}
function syntheticSeries() {
  return [0, 1].map(i => syntheticEvent({ id: `offline-duration-series-${i + 1}`, title: `OFFLINE Duration Course L${i + 1}`,
    seriesId: 'offline-duration-series', seriesTitle: 'OFFLINE Duration Course', type: 'Course',
    date: addDays('2026-12-12', i * 7), endDate: addDays('2026-12-12', i * 7),
    startTime: i ? '18:00' : '15:00', endTime: i ? '20:15' : '17:45',
    naming: { mode: 'general', startNo: 1, term: 1, parts: 1 }, sessionNo: i + 1 }));
}

// Helper boundaries are tested separately from browser time-input sanitization.
test('real helper adds 30 minutes, pads HH:MM, and refuses invalid or next-day ends', () => fixture(async h => {
  assert.equal(typeof h.w.getBookingEndTime, 'function', 'Parent implementation must expose the actual duration helper');
  for (const [start, end] of [['00:00', '00:30'], ['09:05', '09:35'], ['14:00', '14:30'], ['15:45', '16:15'], ['19:00', '19:30'], ['23:29', '23:59']]) {
    assert.equal(h.w.getBookingEndTime(start), end, `Duration for ${start}`);
  }
  for (const start of [undefined, null, '', 'not-a-time', '24:00', '12:60', '23:30', '23:45', '23:59']) {
    assert.equal(h.w.getBookingEndTime(start), '', `Invalid/missing/cross-midnight start ${String(start)} must not wrap`);
  }
}));

test('actual new single editor opens at 19:00–19:30 and submits that default', () => fixture(async h => {
  h.w.openEventEditor(null);
  assert.equal(h.value('#ee-start'), '19:00'); assert.equal(h.value('#ee-end'), '19:30');
  h.event('#ee-title', 'OFFLINE New Default'); await h.save();
  const payload = h.saved('create');
  assert.equal(payload.sessions.length, 1);
  assert.equal(payload.sessions[0].startTime, '19:00'); assert.equal(payload.sessions[0].endTime, '19:30');
}));

test('single input AND change reset +30; manual end survives until the next start edit and is saved', () => fixture(async h => {
  h.w.openEventEditor(null); h.event('#ee-title', 'OFFLINE Single Edits');
  h.event('#ee-start', '14:00', 'input'); assert.equal(h.value('#ee-end'), '14:30');
  h.event('#ee-start', '15:45', 'change'); assert.equal(h.value('#ee-end'), '16:15');
  h.event('#ee-end', '17:00', 'input'); assert.equal(h.value('#ee-end'), '17:00');
  assert.equal(h.value('#ee-start'), '15:45', 'End input must not change start');
  h.event('#ee-end', '17:15', 'change'); assert.equal(h.value('#ee-end'), '17:15');
  h.event('#ee-start', '16:00', 'input'); assert.equal(h.value('#ee-end'), '16:30');
  await h.save(); const payload = h.saved('create');
  assert.equal(payload.sessions[0].startTime, '16:00'); assert.equal(payload.sessions[0].endTime, '16:30');
}));

test('opening and saving an existing explicit single end does not normalize it to +30', () => fixture(async h => {
  const old = syntheticEvent(); h.seed([old]); h.w.openEventEditor(h.w.feedEvents[0]);
  assert.equal(h.value('#ee-start'), old.startTime); assert.equal(h.value('#ee-end'), old.endTime);
  assert.deepEqual(clone(h.w.feedEvents[0]), old, 'Opening must not mutate the original synthetic feed');
  assert.equal(h.writes.length, 0); await h.save(); const payload = h.saved('update');
  assert.equal(payload.id, old.id); assert.equal(payload.startTime, old.startTime); assert.equal(payload.endTime, old.endTime);
}));

test('single all-day checkbox guards both start events and submits empty timed values', () => fixture(async h => {
  h.w.openEventEditor(null); h.event('#ee-title', 'OFFLINE All Day'); h.event('#ee-end', '17:00');
  h.checkbox('#ee-allday', true); assert.equal(h.node('#ee-times').classList.contains('hidden'), true);
  h.event('#ee-start', '14:00', 'input'); assert.equal(h.value('#ee-end'), '17:00');
  h.event('#ee-start', '15:45', 'change'); assert.equal(h.value('#ee-end'), '17:00');
  await h.save(); const payload = h.saved('create');
  assert.equal(payload.allDay, true); assert.equal(payload.sessions[0].startTime, ''); assert.equal(payload.sessions[0].endTime, '');
}));

test('single midnight/invalid input never wraps and validation blocks a captured save', () => fixture(async h => {
  h.w.openEventEditor(null); h.event('#ee-title', 'OFFLINE Invalid Midnight');
  h.event('#ee-start', '23:30', 'input'); assert.equal(h.value('#ee-end'), '');
  await h.save(); h.invalidSave();
  h.event('#ee-start', '23:45', 'change'); assert.equal(h.value('#ee-end'), '');
  h.event('#ee-start', '', 'input'); assert.equal(h.value('#ee-end'), '');
  await h.save(); h.invalidSave();
  h.event('#ee-start', '14:00', 'change'); assert.equal(h.value('#ee-end'), '14:30');
  await h.save(); assert.equal(h.saved('create').sessions[0].endTime, '14:30');
}));

test('new batch defaults generate matching 19:00–19:30 rows and submit all three', () => fixture(async h => {
  await h.newPlan();
  assert.equal(h.value('#ee-first-start'), '19:00'); assert.equal(h.value('#ee-first-end'), '19:30');
  await h.regen(); assert.equal(h.rows().length, 3);
  assert.deepEqual(h.rows().map(r => [r.date, r.startTime, r.endTime]), [
    ['2026-12-12', '19:00', '19:30'], ['2026-12-19', '19:00', '19:30'], ['2026-12-26', '19:00', '19:30']
  ]);
  assert.equal(h.writes.length, 0, 'Generation is not a save');
  await h.save(); const payload = h.saved('create');
  assert.equal(payload.sessions.length, 3);
  assert.deepEqual(payload.sessions.map(r => [r.startTime, r.endTime]), Array.from({ length: 3 }, () => ['19:00', '19:30']));
}));

test('batch first-start responds independently to input/change, permits manual first-end, and generates +30 payloads', () => fixture(async h => {
  await h.newPlan();
  h.event('#ee-first-start', '14:00', 'input'); assert.equal(h.value('#ee-first-end'), '14:30');
  h.event('#ee-first-start', '15:45', 'change'); assert.equal(h.value('#ee-first-end'), '16:15');
  h.event('#ee-first-end', '17:00', 'input'); assert.equal(h.value('#ee-first-end'), '17:00');
  h.event('#ee-first-end', '17:15', 'change'); assert.equal(h.value('#ee-first-end'), '17:15');
  h.event('#ee-first-start', '16:00', 'change'); assert.equal(h.value('#ee-first-end'), '16:30');
  await h.regen(); assert.deepEqual(h.rows().map(r => [r.startTime, r.endTime]), Array.from({ length: 3 }, () => ['16:00', '16:30']));
  await h.save(); assert.deepEqual(h.saved('create').sessions.map(r => [r.startTime, r.endTime]), Array.from({ length: 3 }, () => ['16:00', '16:30']));
}));

test('per-session input/change update DOM AND row model; manual end remains allowed and unrelated rows stay intact', () => fixture(async h => {
  await h.newPlan(); await h.regen();
  h.event(h.field(0, 'startTime'), '14:00', 'input'); assert.equal(h.value(h.field(0, 'endTime')), '14:30');
  h.event(h.field(0, 'startTime'), '15:45', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '16:15');
  h.event(h.field(0, 'endTime'), '17:00', 'input'); assert.equal(h.value(h.field(0, 'endTime')), '17:00');
  h.event(h.field(0, 'startTime'), '16:00', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '16:30');
  h.event(h.field(1, 'endTime'), '21:00', 'input');
  assert.equal(h.value(h.field(1, 'endTime')), '21:00', 'Independent manual end remains editable');
  assert.equal(h.value(h.field(2, 'endTime')), '19:30', 'Other row must not change');
  // Toggle twice to force actual renderRows to recreate controls from its closure.
  // A DOM-only implementation would lose the matching end at this point.
  h.checkbox('#ee-plan-allday', true); h.checkbox('#ee-plan-allday', false);
  assert.deepEqual(h.rows().map(r => [r.startTime, r.endTime]), [['16:00', '16:30'], ['19:00', '21:00'], ['19:00', '19:30']]);
  await h.save(); const payload = h.saved('create');
  assert.deepEqual(payload.sessions.map(r => [r.startTime, r.endTime]), [['16:00', '16:30'], ['19:00', '21:00'], ['19:00', '19:30']]);
}));

test('existing series retains explicit ends on opening; a change-only row edit saves the matching +30 end', () => fixture(async h => {
  const old = syntheticSeries(); h.seed(old); h.w.openEventEditor(h.w.feedEvents[0]);
  assert.equal(h.value('#ee-end'), '17:45'); assert.equal(h.value('#ee-first-end'), '17:45');
  h.click('input[name="ee-scope"][value="series"]'); await h.settle();
  assert.deepEqual(h.rows().map(r => [r.id, r.startTime, r.endTime]), old.map(r => [r.id, r.startTime, r.endTime]));
  assert.equal(h.writes.length, 0);
  h.event(h.field(0, 'startTime'), '15:45', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '16:15');
  await h.save(); const payload = h.saved('saveSeries');
  assert.deepEqual(payload.sessions.map(r => [r.id, r.startTime, r.endTime]), [[old[0].id, '15:45', '16:15'], [old[1].id, '18:00', '20:15']]);
  assert.equal(payload.expectedUpdates[old[0].id], old[0].updated);
  assert.deepEqual(clone(h.w.feedEvents), old, 'No fixture storage/feed mutation even after captured save');
}));

test('plan all-day guards first-start and row-start events without resetting stored manual ends', () => fixture(async h => {
  await h.newPlan(); await h.regen();
  h.event('#ee-first-end', '17:00'); h.event(h.field(0, 'endTime'), '21:00');
  // Isolate the checkbox-state guard while timed row controls still exist; the
  // normal checkbox change immediately rerenders them away in the real editor.
  h.node('#ee-plan-allday').checked = true;
  h.event('#ee-first-start', '14:00', 'input'); assert.equal(h.value('#ee-first-end'), '17:00');
  h.event('#ee-first-start', '15:45', 'change'); assert.equal(h.value('#ee-first-end'), '17:00');
  h.event(h.field(0, 'startTime'), '14:00', 'input'); assert.equal(h.value(h.field(0, 'endTime')), '21:00');
  h.event(h.field(0, 'startTime'), '15:45', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '21:00');
  h.node('#ee-plan-allday').dispatchEvent(new h.w.Event('change', { bubbles: true }));
  assert.equal(h.node('#ee-first-times').classList.contains('hidden'), true);
  assert.equal(h.node('#ee-sessions').querySelectorAll('[data-field="startTime"], [data-field="endTime"]').length, 0);
  h.checkbox('#ee-plan-allday', false);
  assert.equal(h.value(h.field(0, 'endTime')), '21:00', 'Guard must preserve row-model end across rerender');
  h.checkbox('#ee-plan-allday', true); await h.save(); const payload = h.saved('create');
  assert.equal(payload.allDay, true);
  assert.ok(payload.sessions.every(r => r.startTime === '' && r.endTime === ''), 'All-day payload omits all timed values');
}));

test('batch first-start and row-start midnight values never wrap or create valid timed saves', () => fixture(async h => {
  await h.newPlan();
  h.event('#ee-first-start', '23:30', 'input'); assert.equal(h.value('#ee-first-end'), '');
  h.event('#ee-first-start', '23:45', 'change'); assert.equal(h.value('#ee-first-end'), '');
  h.event('#ee-first-start', '', 'change'); assert.equal(h.value('#ee-first-end'), '');
  h.event('#ee-first-start', '19:00', 'input'); assert.equal(h.value('#ee-first-end'), '19:30'); await h.regen();
  h.event(h.field(0, 'startTime'), '23:30', 'input'); assert.equal(h.value(h.field(0, 'endTime')), '');
  await h.save(); h.invalidSave();
  h.event(h.field(0, 'startTime'), '23:45', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '');
  await h.save(); h.invalidSave();
  h.event(h.field(0, 'startTime'), '', 'input'); assert.equal(h.value(h.field(0, 'endTime')), '');
  h.event(h.field(0, 'startTime'), '14:00', 'change'); assert.equal(h.value(h.field(0, 'endTime')), '14:30');
  await h.save(); assert.equal(h.saved('create').sessions[0].endTime, '14:30');
}));

(async () => {
  // Fail even if an unexpected application promise/timer never settles.
  const watchdog = setTimeout(() => { console.error('FAIL offline duration suite exceeded its finite 15-second deadline'); process.exit(1); }, 15000);
  try {
    console.log(`Offline booking duration DOM tests: jsdom@26.1.0 (${dependencyPath})`);
    console.log(`index.html snapshot sha256=${sourceHash}; fixed now=${FIXED_NOW}; real helper/editor slice only.`);
    for (const { name, fn } of tests) {
      try { await fn(); totals.passed++; console.log(`PASS ${name}`); }
      catch (error) { totals.failed++; console.error(`FAIL ${name}\n${error.stack || error}`); }
    }
    const finalHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'index.html'))).digest('hex');
    if (finalHash !== sourceHash) console.log(`NOTE index.html changed during run; results belong to initial snapshot ${sourceHash}. Rerun after parent app edits finish.`);
    console.log(`RESULT ${totals.passed}/${tests.length} passed; ${totals.failed} failed; ${totals.namingReads} in-memory naming reads; ${totals.writes} captured submits; ${totals.networkAttempts} network attempts; ${totals.storageAttempts} storage mutations. ZERO LIVE SERVICES.`);
    if (totals.failed || totals.networkAttempts || totals.storageAttempts) process.exitCode = 1;
  } finally { clearTimeout(watchdog); }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
