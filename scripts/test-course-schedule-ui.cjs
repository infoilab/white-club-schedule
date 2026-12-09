#!/usr/bin/env node
'use strict';
/**
 * Fully offline, finite DOM regression for the real course editor in index.html.
 * Run: node scripts/test-course-schedule-ui.cjs
 * Optional: WHITECLUB_UI_HARNESS=/home/ubuntu/white-club-ui-tests node scripts/test-course-schedule-ui.cjs
 * Dependency: jsdom@26.1.0 in the external harness (never in this repository).
 * No HTTP server, browser/CDN/SDK loading, Firebase initialization, commit or push.
 * Only the normalizeCourseNaming -> openAttentionModal source slice is evaluated;
 * application behavior is not rewritten. Saves are captured and merged into memory.
 * Modern titles/identities are generated with the current application helpers, so
 * suffix changes do not require hard-coded new-format fixture changes here.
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
const FIXED_NOW = '2026-12-09T08:00:00Z'; // 16:00 Hong Kong; no wall-clock-dependent tests.
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const addDays = (date, count) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
};
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const totals = { passed: 0, failed: 0, namingReads: 0, writes: 0, networkAttempts: 0 };

function createHarness({ manualNamingTimeout = false } = {}) {
  const errors = [], network = [], reads = [], writes = [], remarksLoaded = [], toasts = [], confirmations = [];
  const records = new Map();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error));
  class OfflineResources extends ResourceLoader {
    fetch(url) { network.push(`resource:${url}`); throw new Error(`OFFLINE: resource blocked: ${url}`); }
  }
  const dom = new JSDOM('<!doctype html><html><head></head><body><main></main></body></html>', {
    url: 'https://whiteclub-course-schedule.invalid/', runScripts: 'outside-only',
    resources: new OfflineResources(), virtualConsole, pretendToBeVisual: true
  });
  const w = dom.window;
  const NativeDate = w.Date;
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
    static now() { return NativeDate.parse(FIXED_NOW); }
  }
  w.Date = FixedDate;
  const blocked = kind => (...args) => { network.push(`${kind}:${String(args[0] || '')}`); throw new Error(`OFFLINE: ${kind} is forbidden`); };
  w.fetch = blocked('fetch');
  w.XMLHttpRequest = blocked('XMLHttpRequest');
  w.WebSocket = blocked('WebSocket');
  w.EventSource = blocked('EventSource');
  w.open = blocked('window.open');
  w.navigator.sendBeacon = blocked('sendBeacon');
  w.addEventListener('error', e => { errors.push(e.error || new Error(e.message)); e.preventDefault(); });
  w.addEventListener('unhandledrejection', e => { errors.push(e.reason); e.preventDefault(); });
  w.HTMLElement.prototype.scrollIntoView = function () {};
  const timeoutCallbacks = new Map(), namingTimeoutDelays = [];
  if (manualNamingTimeout) {
    const realSetTimeout = w.setTimeout.bind(w), realClearTimeout = w.clearTimeout.bind(w);
    let id = -1;
    // Only the actual 15-second naming watchdog is intercepted. Other timers are real.
    w.setTimeout = (callback, delay, ...args) => {
      if (delay === 15000) {
        const key = id--;
        timeoutCallbacks.set(key, () => callback(...args)); namingTimeoutDelays.push(delay);
        return key;
      }
      return realSetTimeout(callback, delay, ...args);
    };
    w.clearTimeout = key => timeoutCallbacks.has(key) ? timeoutCallbacks.delete(key) : realClearTimeout(key);
  }
  const parseYMD = date => new w.Date(`${date}T00:00:00Z`);
  const formatDateYMD = date => Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
  Object.assign(w, {
    ILAB_TEST_MODE: true, FORMAL_FEED: false,
    EVENT_TYPES: [{ key: 'Course', label: '課程', hex: '#2563eb' }, { key: 'Workshop', label: '工作坊', hex: '#7c3aed' }],
    VENUES: [{ key: '2F', code: '2F', label: '2/F' }], DEFAULT_VENUE: '2F',
    HK_HOLIDAYS: { '2026-12-25': 'Christmas', '2027-01-01': 'New Year' },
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
    loadRemark: async event => { remarksLoaded.push(event.id); return records.get(event.id)?.remark || ''; },
    openFeedModal: (id, contents) => {
      let modal = w.document.getElementById(id);
      if (!modal) { modal = w.document.createElement('div'); modal.id = id; w.document.body.append(modal); }
      modal.className = ''; modal.innerHTML = contents;
      modal.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => w.closeFeedModal(id)));
    },
    closeFeedModal: id => w.document.getElementById(id)?.classList.add('hidden'),
    confirm: message => { confirmations.push(message); return true; }
  });
  const publicEvent = event => {
    const result = clone(event);
    delete result.remark; delete result.desc; delete result.description;
    return result;
  };
  let lookup = () => ({ ok: true, events: [...records.values()].map(publicEvent) });
  w.sendCalendarWrite = (payload, options = {}) => {
    if (payload.action === 'getSeriesNaming') {
      const entry = { payload: clone(payload), signal: options.signal };
      reads.push(entry);
      return Promise.resolve().then(() => lookup(entry, reads.length));
    }
    writes.push(clone(payload));
    assert.equal(payload.action, 'saveSeries', 'Only an explicitly submitted in-memory saveSeries is expected');
    // Model the bridge preservation contract: omitted private remarks stay unchanged.
    for (const id of payload.deletedIds || []) records.delete(id);
    for (const session of payload.sessions || []) {
      const id = session.id || `offline-new-${records.size + 1}`;
      const old = records.get(id) || {};
      const saved = { ...old, ...clone(session), id, type: old.type || payload.type, venues: clone(payload.venues),
        seriesId: payload.seriesId, seriesTitle: payload.title, naming: clone(payload.naming) };
      if (Object.hasOwn(session, 'remark')) saved.remark = session.remark;
      else if (payload.remark !== undefined) saved.remark = payload.remark;
      else saved.remark = old.remark || '';
      saved.hasRemark = !!saved.remark;
      records.set(id, saved);
    }
    return Promise.resolve({ ok: true });
  };
  w.eval(`${editorSource}\n//# sourceURL=whiteclub-course-editor-offline.js`);
  const h = {
    w, dom, errors, network, reads, writes, remarksLoaded, toasts, confirmations, namingTimeoutDelays,
    node(selector) { const node = w.document.querySelector(selector); assert.ok(node, `Missing DOM control: ${selector}`); return node; },
    click(selector) { const node = h.node(selector); node.click(); return node; },
    input(selector, value) { const node = h.node(selector); node.value = String(value); node.dispatchEvent(new w.Event('input', { bubbles: true })); node.dispatchEvent(new w.Event('change', { bubbles: true })); return node; },
    checkbox(selector, checked) { const node = h.node(selector); if (node.checked !== checked) node.click(); assert.equal(node.checked, checked); },
    rows(container = h.node('#ee-sessions')) {
      return Array.from(container.querySelectorAll('.ee-session-row'), row => {
        const val = field => row.querySelector(`[data-field="${field}"]`)?.value ?? '';
        return { id: row.dataset.sessionId || null, title: val('title'), date: val('date'), startTime: val('startTime'), endTime: val('endTime'), remark: val('remark') };
      });
    },
    rowField(id, field) { return `#ee-sessions [data-session-id="${id}"] [data-field="${field}"]`; },
    snapshot() { return clone([...records.values()]); },
    metadata() { return { ok: true, events: [...records.values()].map(publicEvent) }; },
    setLookup(fn) { lookup = fn; },
    seed(events, visibleIds) {
      records.clear(); for (const event of events) records.set(event.id, clone(event));
      w.feedEvents = events.filter(e => !visibleIds || visibleIds.includes(e.id)).map(publicEvent);
    },
    async settle() { await nextTurn(); await nextTurn(); },
    async until(predicate, message) {
      for (let i = 0; i < 40; i++) { if (predicate()) return; await nextTurn(); }
      assert.ok(predicate(), message || 'DOM operation did not settle within the bounded offline wait');
    },
    async whole(id = w.feedEvents[0]?.id) {
      const event = w.feedEvents.find(e => e.id === id); assert.ok(event, `Missing fixture ${id}`);
      w.openEventEditor(event);
      h.click('input[name="ee-scope"][value="series"]');
      await h.settle();
      assert.ok(!h.node('#ee-plan-fields').classList.contains('hidden'), 'Whole-course panel visible');
      h.checkbox('#ee-skip-holidays', false);
    },
    async loadNotes(ids = h.rows().map(r => r.id).filter(Boolean)) {
      for (const id of ids) {
        const details = h.node(`#ee-sessions [data-session-id="${id}"] details`);
        if (!details.open) h.click(`#ee-sessions [data-session-id="${id}"] summary`);
      }
      await h.until(() => ids.every(id => !h.node(h.rowField(id, 'remark')).disabled), 'Lazy private notes must load after real summary clicks');
      await h.settle();
    },
    async add() { h.click('#ee-add-session'); await h.until(() => !h.node('#ee-add-session').disabled); await h.settle(); },
    async regen() { h.click('#ee-regen'); await h.until(() => !h.node('#ee-regen').disabled); await h.settle(); },
    skip(date) { h.input('#ee-skip-date', date); h.click('#ee-add-skip-date'); },
    selectedSkips() { return Array.from(h.node('#ee-skip-dates').querySelectorAll('[data-remove-skip]'), e => e.dataset.removeSkip).sort(); },
    cancel(which = 'cancel') { const buttons = h.node('#event-editor-form').querySelectorAll('[data-close-modal]'); buttons[which === 'close' ? 0 : buttons.length - 1].click(); },
    async save() {
      h.node('#event-editor-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
      await h.settle();
    },
    visibleStatus(pattern) {
      const node = h.node('#ee-plan-status');
      assert.ok(!node.classList.contains('hidden'), 'Plan status must be visible');
      assert.equal(node.getAttribute('role'), 'status'); assert.equal(node.getAttribute('aria-live'), 'polite');
      assert.match(node.textContent, pattern);
    },
    error(pattern) { const node = h.node('#ee-error'); assert.ok(!node.classList.contains('hidden'), 'Error must be visible'); assert.match(node.textContent, pattern); },
    fireNamingTimeout() {
      assert.equal(timeoutCallbacks.size, 1, 'Exactly one pending 15-second watchdog');
      assert.deepEqual(namingTimeoutDelays, [15000], 'Use the actual 15-second deadline, not a test-specific app change');
      const [id, callback] = timeoutCallbacks.entries().next().value; timeoutCallbacks.delete(id); callback();
    },
    safety() {
      assert.equal(w.location.hostname, 'whiteclub-course-schedule.invalid'); assert.equal(w.ILAB_TEST_MODE, true);
      assert.equal(w.document.querySelectorAll('script, iframe, link[src], link[rel="stylesheet"]').length, 0, 'No SDK or external document elements loaded');
      assert.equal(w.firebase, undefined, 'Firebase SDK is not initialized');
      assert.equal(w.localStorage.length, 0, 'No persistent production or fixture storage is needed');
      assert.deepEqual(network, [], 'Zero network attempts, including blocked attempts');
      assert.deepEqual(errors.map(e => String(e?.stack || e)), [], 'No jsdom/page runtime errors');
    },
    dispose() { totals.namingReads += reads.length; totals.writes += writes.length; totals.networkAttempts += network.length; dom.window.close(); }
  };
  return h;
}

async function fixture(fn, options) {
  const h = createHarness(options);
  try { await fn(h); h.safety(); }
  finally { h.dispose(); }
}
function generalFixture({ count = 12, first = '2026-10-03', course = '一般課程', custom = true } = {}) {
  const naming = { mode: 'general', startNo: 1, term: 1, parts: 1 };
  return Array.from({ length: count }, (_, i) => ({
    id: `general-${i + 1}`, title: custom && i === 1 ? '第二堂手改名稱（完整保留）' : `${course} L${i + 1}`,
    seriesTitle: course, seriesId: 'offline-general', type: 'Course', venues: ['2F'],
    date: addDays(first, i * 7), endDate: addDays(first, i * 7), startTime: i % 2 ? '19:15' : '19:00', endTime: '20:30',
    allDay: false, naming: clone(naming), sessionNo: i + 1, updated: `version-${i + 1}`,
    remark: `PRIVATE 原第${i + 1}堂備註\n保留原 ID`, hasRemark: true
  }));
}
function modernFixture(h, { count = 12, restart = false, firstA = '2026-10-03', firstB = '2026-10-04', custom = true } = {}) {
  const naming = { mode: 'classical', startNo: 1, term: 1, parts: 2, lessonsPerTerm: 4, ...(restart ? { restartPerTerm: true } : {}) };
  const course = restart ? '古文重編' : '古文接續';
  return Array.from({ length: count * naming.parts }, (_, offset) => {
    const lesson = Math.floor(offset / naming.parts), part = offset % naming.parts + 1;
    const date = addDays(part === 1 ? firstA : firstB, lesson * 7);
    const title = h.w.courseLessonTitle(course, naming, offset);
    const identity = clone(h.w.courseLessonIdentity(naming, offset));
    assert.equal(h.w.parseCourseLessonTitle(title)?.part, part, 'Current title helper and parser must agree for generated fixtures');
    return { id: `modern-${lesson + 1}-${part}`, title: custom && offset === 1 ? '古文第二場手改課名（不可重寫）' : title,
      seriesTitle: course, seriesId: 'offline-modern', type: 'Course', venues: ['2F'], date, endDate: date,
      startTime: part === 1 ? '19:00' : '14:00', endTime: part === 1 ? '20:30' : '15:30', allDay: false,
      naming: clone(naming), lessonIdentity: identity, sessionNo: offset + 1, updated: `modern-version-${offset + 1}`,
      remark: `PRIVATE 古文${lesson + 1}/${part}\n逐堂備註`, hasRemark: true };
  });
}
function assertOriginalRows(h, originals, { dates = true, remarks = false } = {}) {
  const byId = new Map(h.rows().map(row => [row.id, row]));
  for (const old of originals) {
    const row = byId.get(old.id); assert.ok(row, `Original ID disappeared: ${old.id}`);
    assert.equal(row.title, old.title, `Saved title changed for ${old.id}`);
    assert.equal(row.startTime, old.startTime, `Saved start time changed for ${old.id}`);
    assert.equal(row.endTime, old.endTime, `Saved end time changed for ${old.id}`);
    if (dates) assert.equal(row.date, old.date, `Protected date changed for ${old.id}`);
    if (remarks) assert.equal(row.remark, old.remark, `Private note changed for ${old.id}`);
  }
}
function assertSaved(h, originals, { dates = true, remarks = new Map(), identityOmissions = new Set() } = {}) {
  assert.equal(h.writes.length, 1, 'Only an actual submit may produce one save');
  const payload = h.writes[0]; assert.equal(payload.action, 'saveSeries'); assert.equal(payload.preserveTypes, true);
  const submitted = new Map(payload.sessions.map(s => [s.id, s]));
  const saved = new Map(h.snapshot().map(s => [s.id, s]));
  for (const old of originals) {
    const row = submitted.get(old.id); assert.ok(row, `Payload lost original ID ${old.id}`);
    assert.equal(row.title, old.title); assert.equal(payload.expectedUpdates[old.id], old.updated);
    if (dates) assert.equal(row.date, old.date);
    assert.equal(row.startTime, old.startTime); assert.equal(row.endTime, old.endTime);
    const expected = remarks.has(old.id) ? remarks.get(old.id) : old.remark;
    if (remarks.has(old.id)) assert.equal(row.remark, expected, 'Explicit dirty note must be included');
    else assert.equal(Object.hasOwn(row, 'remark'), false, 'Untouched private note must be omitted, not overwritten with an empty string');
    assert.equal(saved.get(old.id).remark, expected, `Bridge preservation contract broken for ${old.id}`);
    if (old.lessonIdentity) {
      // A stale public feed may lack the identity. The full naming read can repair
      // allocation without forcing a write of unchanged, server-owned identity.
      if (identityOmissions.has(old.id)) assert.equal(Object.hasOwn(row, 'lessonIdentity'), false);
      else assert.deepEqual(row.lessonIdentity, old.lessonIdentity);
      assert.deepEqual(saved.get(old.id).lessonIdentity, old.lessonIdentity, 'Omitted identity must remain attached to the saved ID');
    }
  }
  assert.equal(h.node('#modal-event-editor').classList.contains('hidden'), true, 'Successful submit closes editor');
}

// General/modern add semantics and exact saved data preservation.
test('general add increments count, retains original ID/title/notes, and save captures a preserving payload', () => fixture(async h => {
  const old = generalFixture({ count: 3, first: '2026-12-12' }); h.seed(old); await h.whole(); await h.loadNotes();
  await h.add(); assert.equal(h.rows().length, 4); assert.equal(h.node('#ee-count').value, '4'); assert.equal(h.node('#ee-list-count').textContent, '4');
  assert.equal(h.rows().at(-1).title, h.w.courseLessonTitle(old[0].seriesTitle, old[0].naming, 3));
  assertOriginalRows(h, old, { remarks: true }); h.visibleStatus(/已加入.*儲存/); assert.equal(h.writes.length, 0);
  await h.save(); assertSaved(h, old); assert.equal(h.writes[0].sessions.length, 4); assert.deepEqual(h.writes[0].deletedIds, []);
}));
test('modern add allocates one complete new lesson with two offerings and increases content count', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, firstA: '2026-12-12', firstB: '2026-12-13' }); h.seed(old); await h.whole(); await h.loadNotes();
  await h.add(); assert.equal(h.rows().length, 6); assert.equal(h.node('#ee-count').value, '3');
  assert.match(h.node('#ee-list-count').textContent, /^3堂・6/); assertOriginalRows(h, old, { remarks: true });
  const added = h.rows().filter(row => !row.id);
  assert.deepEqual(added.map(r => r.title), [4, 5].map(offset => h.w.courseLessonTitle(old[0].seriesTitle, old[0].naming, offset)));
  assert.deepEqual(added.map(r => r.date), ['2026-12-26', '2026-12-27']);
  await h.save(); assertSaved(h, old);
  assert.deepEqual(h.writes[0].sessions.filter(s => !s.id).map(s => s.lessonIdentity), [4, 5].map(offset => clone(h.w.courseLessonIdentity(old[0].naming, offset))));
}));
test('full-series naming read includes unseen later lessons without materializing or overwriting them', () => fixture(async h => {
  const old = generalFixture({ count: 3, first: '2026-12-12', custom: false }); old[2].date = '2028-12-12'; old[2].endDate = old[2].date;
  h.seed(old, [old[0].id]); await h.whole(); await h.add();
  assert.equal(h.rows().length, 2); assert.equal(h.rows().at(-1).title, h.w.courseLessonTitle(old[0].seriesTitle, old[0].naming, 3));
  await h.save(); assert.equal(h.snapshot().find(e => e.id === old[2].id).remark, old[2].remark);
  assert.equal(h.snapshot().find(e => e.id === old[2].id).date, old[2].date); assert.deepEqual(h.writes[0].deletedIds, []);
}));

for (const mode of ['general', 'modern']) {
  test(`${mode}: deferred lookup shows visible reading status, resolves once, and subsequent additions reuse it`, () => fixture(async h => {
    const old = mode === 'general' ? generalFixture({ count: 2, first: '2026-12-12' }) : modernFixture(h, { count: 2, firstA: '2026-12-12', firstB: '2026-12-13' });
    h.seed(old); const pending = deferred(); h.setLookup(() => pending.promise); await h.whole(); const before = h.rows();
    h.click('#ee-add-session'); await h.until(() => h.reads.length === 1); h.visibleStatus(/正在.*完整課程/);
    assert.equal(h.node('#ee-add-session').disabled, true); assert.equal(h.node('#ee-regen').disabled, true);
    assert.match(h.node('#ee-add-session').textContent, /讀取/); assert.deepEqual(h.rows(), before);
    h.click('#ee-add-session'); assert.equal(h.reads.length, 1, 'Disabled real click cannot duplicate lookup');
    assert.equal(h.reads[0].payload.seriesId, old[0].seriesId); assert.ok(h.reads[0].signal, 'Lookup carries an abort signal');
    pending.resolve(h.metadata()); await h.until(() => !h.node('#ee-add-session').disabled); await h.settle();
    const amount = mode === 'general' ? 1 : 2; assert.equal(h.rows().length, before.length + amount);
    await h.add(); assert.equal(h.rows().length, before.length + amount * 2); assert.equal(h.reads.length, 1, 'Complete identity basis is cached per editor');
    assertOriginalRows(h, old); assert.equal(h.writes.length, 0);
  }));
}
test('rejected full-series lookup leaves rows untouched and original button can retry successfully', () => fixture(async h => {
  const old = modernFixture(h, { count: 2 }); h.seed(old); const pending = deferred(); const metadata = h.metadata();
  h.setLookup((_, n) => n === 1 ? pending.promise : metadata); await h.whole(); const before = h.rows();
  h.click('#ee-add-session'); await h.until(() => h.reads.length === 1); pending.reject(new Error('INJECTED OFFLINE READ FAILURE'));
  await h.until(() => !h.node('#ee-add-session').disabled); h.error(/INJECTED OFFLINE READ FAILURE/); h.visibleStatus(/INJECTED OFFLINE READ FAILURE/);
  assert.deepEqual(h.rows(), before); assert.equal(h.node('#ee-regen').disabled, false); assert.equal(h.writes.length, 0);
  await h.add(); assert.equal(h.reads.length, 2); assert.equal(h.rows().length, old.length + 2); assert.equal(h.node('#ee-error').classList.contains('hidden'), true);
}));
for (const close of ['cancel', 'close']) {
  test(`pending lookup: ${close} and reopen prevents late additions or errors in either editor`, () => fixture(async h => {
    const old = generalFixture({ count: 2 }); h.seed(old); const pending = deferred(); h.setLookup(() => pending.promise);
    await h.whole(); const oldContainer = h.node('#ee-sessions'), before = h.rows(oldContainer), records = h.snapshot();
    h.click('#ee-add-session'); await h.until(() => h.reads.length === 1); h.cancel(close);
    assert.equal(h.node('#modal-event-editor').classList.contains('hidden'), true);
    await h.whole(); const reopened = h.rows(); pending.resolve(h.metadata()); await h.settle();
    assert.deepEqual(h.rows(oldContainer), before); assert.deepEqual(h.rows(), reopened);
    assert.equal(h.node('#ee-error').classList.contains('hidden'), true); assert.equal(h.node('#ee-plan-status').classList.contains('hidden'), true);
    assert.equal(h.node('#ee-add-session').disabled, false); assert.deepEqual(h.snapshot(), records); assert.equal(h.writes.length, 0);
  }));
}
test('15-second timeout is visible, aborts lookup, permits retry, and ignores a later stale resolution', () => fixture(async h => {
  const old = generalFixture({ count: 2 }); h.seed(old); const pending = deferred(), metadata = h.metadata();
  h.setLookup((_, n) => n === 1 ? pending.promise : metadata); await h.whole(); const before = h.rows();
  h.click('#ee-add-session'); await h.until(() => h.reads.length === 1); h.visibleStatus(/正在.*完整課程/); h.fireNamingTimeout();
  await h.until(() => !h.node('#ee-add-session').disabled); h.error(/逾時.*重試/); h.visibleStatus(/逾時/);
  assert.equal(h.reads[0].signal.aborted, true); assert.deepEqual(h.rows(), before); assert.equal(h.writes.length, 0);
  await h.add(); assert.equal(h.reads.length, 2); assert.equal(h.rows().length, 3);
  pending.resolve(metadata); await h.settle(); assert.equal(h.rows().length, 3); assert.equal(h.node('#ee-error').classList.contains('hidden'), true);
}, { manualNamingTimeout: true }));
test('unknown modern identity fails closed for add and regen even after authenticated metadata is loaded', () => fixture(async h => {
  const old = modernFixture(h, { count: 2 }); old[1].title = '完全無法解析身份的手改堂名'; delete old[1].lessonIdentity;
  h.seed(old); await h.whole(); const before = h.rows(), beforeCount = h.node('#ee-count').value; await h.add();
  h.error(/未能確認.*識別資料/); assert.deepEqual(h.rows(), before); assert.equal(h.node('#ee-count').value, beforeCount);
  await h.regen(); h.error(/未能確認.*識別資料/); assert.deepEqual(h.rows(), before); assert.equal(h.reads.length, 1); assert.equal(h.writes.length, 0);
}));
test('authenticated full metadata repairs missing feed identity while preserving a custom saved title', () => fixture(async h => {
  const old = modernFixture(h, { count: 2 }); h.seed(old); delete h.w.feedEvents[1].lessonIdentity;
  await h.whole(); await h.add(); assert.equal(h.rows().length, 6); assertOriginalRows(h, old);
  await h.save(); assertSaved(h, old, { identityOmissions: new Set([old[1].id]) });
}));
for (const result of [{ ok: false, events: [] }, { ok: true, events: [] }, { ok: true, events: null }]) {
  test(`invalid full-series response fails closed (${JSON.stringify(result)})`, () => fixture(async h => {
    h.seed(generalFixture({ count: 2 })); h.setLookup(() => result); await h.whole(); const before = h.rows(); await h.add();
    h.error(/未能確認完整課程/); assert.deepEqual(h.rows(), before); assert.equal(h.writes.length, 0); assert.equal(h.node('#ee-add-session').disabled, false);
  }));
}

// Future-only rescheduling, skip-date Set behavior, idempotency, and submit semantics.
test('10 past + lessons 11/12: skip Set accumulates/deduplicates/removes, moves only future and is idempotent', () => fixture(async h => {
  const old = generalFixture(); h.seed(old); await h.whole(); await h.loadNotes();
  assert.equal(h.node('#ee-preserve-past').checked, true); assert.equal(h.node('#ee-reschedule-from').value, '2026-12-09');
  h.input('#ee-reschedule-from', old[10].date); h.input('#ee-first-start', '18:00'); h.input('#ee-first-end', '21:00');
  h.skip(old[10].date); h.skip(old[11].date); h.skip(old[10].date);
  assert.deepEqual(h.selectedSkips(), [old[10].date, old[11].date]); assert.equal(h.node('#ee-skip-date').value, '');
  h.click(`#ee-skip-dates [data-remove-skip="${old[11].date}"]`); assert.deepEqual(h.selectedSkips(), [old[10].date]);
  h.skip(old[11].date); assert.equal(h.writes.length, 0, 'Adding/removing skip chips must not submit');
  await h.regen(); assertOriginalRows(h, old.slice(0, 10), { remarks: true }); assertOriginalRows(h, old.slice(10), { dates: false, remarks: true });
  assert.deepEqual(h.rows().slice(10).map(r => r.date), ['2026-12-26', '2027-01-02']); h.visibleStatus(/保留 10.*調整 2/);
  const once = h.rows(); await h.regen(); assert.deepEqual(h.rows(), once); h.visibleStatus(/調整 0/); assert.equal(h.reads.length, 1);
  assert.equal(h.writes.length, 0); await h.save(); assertSaved(h, old, { dates: false }); assert.deepEqual(h.writes[0].deletedIds, []);
}));
test('removing a skip date before preview affects the schedule and invalid/empty dates cannot enter the Set', () => fixture(async h => {
  const old = generalFixture(); h.seed(old); await h.whole();
  h.click('#ee-add-skip-date'); h.error(/有效停課日/); assert.deepEqual(h.selectedSkips(), []);
  h.input('#ee-skip-date', '2026-02-30'); h.click('#ee-add-skip-date'); h.error(/有效停課日/); assert.deepEqual(h.selectedSkips(), []);
  h.skip(old[10].date); h.skip(old[11].date); h.click(`#ee-skip-dates [data-remove-skip="${old[11].date}"]`);
  await h.regen(); assert.deepEqual(h.rows().slice(10).map(r => r.date), ['2026-12-19', '2026-12-26']); assertOriginalRows(h, old.slice(0, 10));
}));
test('future manual longer gap stays longer instead of being pulled backwards by regen', () => fixture(async h => {
  const old = generalFixture(); old[11].date = '2027-01-16'; old[11].endDate = old[11].date;
  h.seed(old); await h.whole(); h.skip(old[10].date); await h.regen();
  assert.deepEqual(h.rows().slice(10).map(r => r.date), ['2026-12-19', '2027-01-16']); assertOriginalRows(h, old.slice(0, 10));
  const once = h.rows(); await h.regen(); assert.deepEqual(h.rows(), once);
}));
test('Hong Kong same-day already-started lesson is protected while the later unstarted lesson can move', () => fixture(async h => {
  const old = generalFixture({ count: 2, first: '2026-12-09', custom: false });
  old[0].startTime = '15:00'; old[0].endTime = '16:30'; old[1].date = '2026-12-09'; old[1].endDate = old[1].date; old[1].startTime = '17:00'; old[1].endTime = '18:30';
  h.seed(old); await h.whole(); h.skip('2026-12-09'); await h.regen();
  assertOriginalRows(h, [old[0]]); assert.equal(h.rows().find(r => r.id === old[1].id).date, '2026-12-16');
}));
test('modern A/B have independent future streams, retain 20 past offerings and preserve payload identities/notes', () => fixture(async h => {
  const old = modernFixture(h); h.seed(old); await h.whole(); await h.loadNotes();
  h.skip('2026-12-12'); h.skip('2026-12-20'); await h.regen();
  assertOriginalRows(h, old.slice(0, 20), { remarks: true }); assertOriginalRows(h, old.slice(20), { dates: false, remarks: true });
  const byId = new Map(h.rows().map(r => [r.id, r.date]));
  assert.deepEqual(['modern-11-1', 'modern-11-2', 'modern-12-1', 'modern-12-2'].map(id => byId.get(id)), ['2026-12-19', '2026-12-13', '2026-12-26', '2026-12-27']);
  const once = h.rows(); await h.regen(); assert.deepEqual(h.rows(), once); h.visibleStatus(/保留 20/);
  await h.save(); assertSaved(h, old, { dates: false }); assert.deepEqual(h.writes[0].deletedIds, []);
}));
test('reset-mode offerings skip the teaching week together and past rows, global IDs and titles remain stable', () => fixture(async h => {
  const old = modernFixture(h, { restart: true }); h.seed(old); await h.whole(); await h.loadNotes();
  assert.equal(h.node('#ee-naming-mode').value, 'classical-continuous'); h.skip('2026-12-13'); h.skip('2026-12-20'); await h.regen();
  assertOriginalRows(h, old.slice(0, 20), { remarks: true }); assertOriginalRows(h, old.slice(20), { dates: false, remarks: true });
  assert.deepEqual(h.rows().slice(20).map(r => r.date), ['2026-12-26', '2026-12-27', '2027-01-02', '2027-01-03']);
  const once = h.rows(); await h.regen(); assert.deepEqual(h.rows(), once); assert.equal(h.node('#ee-count').value, '12');
  await h.save(); assertSaved(h, old, { dates: false }); assert.equal(h.writes[0].naming.restartPerTerm, true);
}));
test('cancel after adding/skipping/regen makes no submit and leaves all stored originals unchanged', () => fixture(async h => {
  const old = generalFixture(); h.seed(old); await h.whole(); const before = h.snapshot();
  h.skip(old[10].date); await h.regen(); await h.add(); h.cancel(); await h.settle();
  assert.equal(h.node('#modal-event-editor').classList.contains('hidden'), true); assert.equal(h.writes.length, 0); assert.deepEqual(h.snapshot(), before);
}));
test('dirty per-session note travels with its original ID through future regen and is explicitly saved', () => fixture(async h => {
  const old = generalFixture(); h.seed(old); await h.whole(); await h.loadNotes();
  const changedId = old[10].id, newNote = 'PRIVATE 手改未上課堂\n仍然綁原 ID'; h.input(h.rowField(changedId, 'remark'), newNote);
  h.skip(old[10].date); await h.regen(); assert.equal(h.node(h.rowField(changedId, 'remark')).value, newNote);
  assertOriginalRows(h, old.slice(0, 10), { remarks: true }); assert.ok(h.confirmations.length >= 1, 'Actual edited-row confirmation path exercised');
  await h.save(); assertSaved(h, old, { dates: false, remarks: new Map([[changedId, newNote]]) });
}));
for (const mode of ['general', 'modern', 'reset']) {
  test(`${mode}: shrinking count below 10 protected lessons is rejected without dropping past IDs or notes`, () => fixture(async h => {
    const old = mode === 'general' ? generalFixture() : modernFixture(h, { restart: mode === 'reset' });
    h.seed(old); await h.whole(); await h.loadNotes(); const before = h.rows(); h.input('#ee-count', 9); await h.regen();
    h.error(/刪去已上課堂.*保留足夠堂數/); assert.deepEqual(h.rows(), before); assert.equal(h.writes.length, 0);
    // Rejected preview cannot leave stale deletedIds. Submit the retained list.
    await h.save(); assertSaved(h, old); assert.equal(h.writes[0].sessions.length, old.length); assert.deepEqual(h.writes[0].deletedIds, []);
  }));
}
test('count can trim only future lessons to 10 while keeping every protected ID/title/note', () => fixture(async h => {
  const old = generalFixture(); h.seed(old); await h.whole(); await h.loadNotes(); h.input('#ee-count', 10); await h.regen();
  assert.equal(h.rows().length, 10); assertOriginalRows(h, old.slice(0, 10), { remarks: true });
  await h.save(); assertSaved(h, old.slice(0, 10)); assert.deepEqual(h.writes[0].deletedIds.sort(), old.slice(10).map(e => e.id).sort());
  assert.equal(h.snapshot().length, 10);
}));

test('confirmed term 5 L17-L20 titles use 1/4 through 4/4 and L21 rolls to term 6', () => fixture(async h => {
  const naming = { mode: 'classical', startNo: 17, term: 5, parts: 2, lessonsPerTerm: 4 };
  assert.deepEqual(Array.from({ length: 10 }, (_, i) => h.w.courseLessonTitle('古文', naming, i)), [
    '古文 L17・5期・A場 1/4', '古文 L17・5期・B場 1/4',
    '古文 L18・5期・A場 2/4', '古文 L18・5期・B場 2/4',
    '古文 L19・5期・A場 3/4', '古文 L19・5期・B場 3/4',
    '古文 L20・5期・A場 4/4', '古文 L20・5期・B場 4/4',
    '古文 L21・6期・A場 1/4', '古文 L21・6期・B場 1/4'
  ]);
  assert.equal(h.w.courseLessonTitle('古文', { ...naming, startNo: 16, term: 4 }, 0), '古文 L16・4期・A場 4/4');
  assert.equal(h.w.courseLessonTitle('古文', { ...naming, startNo: 18 }, 0), '古文 L18・5期・A場 2/4');
  assert.equal(h.w.courseLessonTitle('古文', { ...naming, startNo: 13, term: 3, lessonsPerTerm: 6 }, 0), '古文 L13・3期・A場 1/6');
  assert.equal(h.w.courseLessonTitle('古文', { mode: 'classical', startNo: 9, term: 3, parts: 2 }, 0), '古文 L9・3期・1節');
  const longTitle = '文'.repeat(187) + ' L17・5期・A場';
  assert.equal(h.w.courseLessonProgressTitle(longTitle, naming), longTitle, 'Progress must not make an existing valid title exceed 200 characters');
}));
test('old/new ratio titles parse to identical identities; malformed ratios and general suffix are rejected', () => fixture(async h => {
  const naming = { mode: 'classical', startNo: 17, term: 5, parts: 2, lessonsPerTerm: 4 };
  assert.deepEqual(clone(h.w.parseCourseLessonTitle('古文 L17・5期・A場 1/4')), clone(h.w.parseCourseLessonTitle('古文 L17・5期・A場')));
  assert.deepEqual(clone(h.w.savedLessonIdentity({ title: '古文 L17・5期・A場 1/4', naming })), { lessonNo: 17, term: 5, offering: 1 });
  const reset = { ...naming, startNo: 1, restartPerTerm: true };
  assert.equal(h.w.courseLessonTitle('古文', reset, 0), '古文 L1・5期・1節 1/4');
  assert.deepEqual(clone(h.w.savedLessonIdentity({ title: '古文 L1・5期・1節 1/4', naming: reset })), { lessonNo: 17, term: 5, offering: 1 });
  for (const title of ['古文 L17・5期・A場 0/4', '古文 L17・5期・A場 5/4', '古文 L17・5期・A場 1/0', '古文 L17・5期・A場 1/61', '一般 L1 1/4', '手改課名 1/4']) assert.equal(h.w.parseCourseLessonTitle(title), null);
}));
test('existing canonical classical titles gain only progress; manual titles, dates, IDs and notes remain intact', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, firstA: '2026-12-12', firstB: '2026-12-13' });
  old.forEach(event => { event.title = event.title.replace(/\s+\d+\/\d+$/, ''); });
  h.seed(old); await h.whole(); await h.loadNotes(); assert.deepEqual(h.snapshot(), old, 'Opening only changes the editor draft');
  const expected = old.map(event => ({ ...event, title: h.w.courseLessonProgressTitle(event.title, event.naming, event.lessonIdentity) }));
  assertOriginalRows(h, expected, { remarks: true });
  assert.equal(h.rows().find(row => row.id === old[1].id).title, old[1].title);
  await h.add(); await h.save(); assertSaved(h, expected); assert.equal(h.writes[0].sessions.length, 6);
}));
test('explicitly editing a saved canonical title wins over automatic progress decoration', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, firstA: '2026-12-12', firstB: '2026-12-13', custom: false });
  old[0].title = old[0].title.replace(/\s+\d+\/\d+$/, ''); h.seed(old); await h.whole();
  h.input(h.rowField(old[0].id, 'title'), old[0].title); await h.add(); await h.regen();
  assert.equal(h.rows().find(row => row.id === old[0].id).title, old[0].title);
  await h.save(); assert.equal(h.writes[0].sessions.find(row => row.id === old[0].id).title, old[0].title);
}));
test('classical continuous mode: past A stays, future B on a stop date and its stream advance independently', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, firstA: '2026-12-08', firstB: '2026-12-10', custom: false });
  h.seed(old); await h.whole(); await h.loadNotes(); h.skip('2026-12-10'); await h.regen();
  const dates = () => ['modern-1-1', 'modern-1-2', 'modern-2-1', 'modern-2-2'].map(id => h.rows().find(row => row.id === id).date);
  assert.deepEqual(dates(), ['2026-12-08', '2026-12-17', '2026-12-15', '2026-12-24']);
  assertOriginalRows(h, [old[0]], { remarks: true }); h.visibleStatus(/保留 1.*調整 2/);
  const once = h.rows(); await h.regen(); assert.deepEqual(h.rows(), once);
  await h.save(); assertSaved(h, old, { dates: false });
}));
test('reset mode: partly taught lesson with a future stopped session fails safely rather than moving history', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, restart: true, firstA: '2026-12-08', firstB: '2026-12-10', custom: false });
  h.seed(old); await h.whole(); const before = h.rows(); h.skip('2026-12-10'); await h.regen();
  h.error(/部分.*已上課.*直接修改/); assert.deepEqual(h.rows(), before); assert.equal(h.writes.length, 0);
}));
test('adding by count after a completed course preserves its teaching weekday beyond the reschedule date', () => fixture(async h => {
  const old = generalFixture({ count: 1, first: '2026-11-28' }); h.seed(old); await h.whole();
  h.input('#ee-count', 2); await h.regen(); assertOriginalRows(h, old);
  assert.equal(h.rows().find(row => !row.id).date, '2026-12-12');
}));
for (const mode of ['general', 'modern']) {
  test(`${mode}: count-added draft follows the complete series' unseen last date, not the visible window`, () => fixture(async h => {
    const old = mode === 'general' ? generalFixture({ count: 3, first: '2026-12-12', custom: false }) : modernFixture(h, { count: 3, firstA: '2026-12-12', firstB: '2026-12-13', custom: false });
    const unseen = mode === 'general' ? old.slice(-1) : old.slice(-2);
    unseen.forEach((event, i) => { event.date = addDays('2028-12-12', i); event.endDate = event.date; });
    const shown = mode === 'general' ? old.slice(0, 1) : old.slice(0, 2);
    h.seed(old, shown.map(event => event.id)); await h.whole(); h.input('#ee-count', 2); await h.regen();
    assert.deepEqual(h.rows().filter(row => !row.id).map(row => row.date), unseen.map(event => addDays(event.date, 7)));
    assertOriginalRows(h, shown); await h.save();
    unseen.forEach(event => assert.equal(h.snapshot().find(row => row.id === event.id).date, event.date));
  }));
}

test('new editor offers only general and continuous classical modes, and continuous term 5 remains L17-L20', () => fixture(async h => {
  h.w.openEventEditor(null); h.click('[data-booking-mode="plan"]');
  assert.deepEqual(Array.from(h.node('#ee-naming-mode').options, option => [option.value, option.textContent]), [['general', '一般模式'], ['classical-continuous', '古文・接續']]);
  h.input('#ee-naming-mode', 'classical-continuous'); h.input('#ee-title', '古文'); h.input('#ee-start-no', 17); h.input('#ee-term', 5);
  h.input('#ee-first-date', '2026-12-12'); h.input('#ee-count', 4); h.checkbox('#ee-skip-holidays', false); await h.regen();
  assert.deepEqual(h.rows().map(row => row.title), ['古文 L17・5期・A場 1/4', '古文 L17・5期・B場 1/4', '古文 L18・5期・A場 2/4', '古文 L18・5期・B場 2/4', '古文 L19・5期・A場 3/4', '古文 L19・5期・B場 3/4', '古文 L20・5期・A場 4/4', '古文 L20・5期・B場 4/4']);
  assert.deepEqual(h.rows().slice(0, 2).map(row => row.date), ['2026-12-12', '2026-12-13']);
  assert.equal(h.writes.length, 0);
}));
test('retired mode is not selectable on existing courses and opening/saving does not migrate stored metadata', () => fixture(async h => {
  const old = modernFixture(h, { count: 2, restart: true, firstA: '2026-12-12', firstB: '2026-12-13' }); h.seed(old); await h.whole();
  assert.deepEqual(Array.from(h.node('#ee-naming-mode').options, option => option.value), ['general', 'classical-continuous']);
  assertOriginalRows(h, old); assert.deepEqual(h.snapshot(), old);
  await h.save(); assertSaved(h, old); assert.equal(h.writes[0].naming.restartPerTerm, true);
}));

(async () => {
  console.log(`Offline DOM course schedule tests: jsdom@26.1.0 (${dependencyPath})`);
  console.log(`index.html snapshot sha256=${sourceHash}; fixed now=${FIXED_NOW}; evaluated only course helpers/editor.`);
  for (const { name, fn } of tests) {
    try { await fn(); totals.passed++; console.log(`PASS ${name}`); }
    catch (error) { totals.failed++; console.error(`FAIL ${name}\n${error.stack || error}`); }
  }
  const finalHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'index.html'))).digest('hex');
  if (finalHash !== sourceHash) console.log(`NOTE index.html changed during run; results belong to initial snapshot ${sourceHash}. Rerun after the parent finishes app edits.`);
  console.log(`RESULT ${totals.passed}/${tests.length} passed; ${totals.failed} failed; ${totals.namingReads} in-memory naming reads; ${totals.writes} captured submits; ${totals.networkAttempts} network attempts. ZERO LIVE SERVICES.`);
  if (totals.failed || totals.networkAttempts) process.exitCode = 1;
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
