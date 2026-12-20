#!/usr/bin/env node
'use strict';
// Same whole-inline-app Node VM/DOM pattern as test-calendar-type-filter.cjs.
// Synthetic fixtures only; no browser, external dependencies, SDK or live services.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.split('<script>').at(-1).split('</script>')[0];
const plain = value => JSON.parse(JSON.stringify(value));
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
let checks = 0;
const pass = label => console.log(`PASS ${++checks}: ${label}`);
class Element {
  constructor(id = '', tag = 'div') {
    this.id = id; this.tagName = tag.toUpperCase(); this.children = []; this.style = {};
    this.dataset = {}; this.value = ''; this.textContent = ''; this.handlers = {};
    this.classes = new Set(['hidden']);
    this.classList = {
      add: (...xs) => xs.forEach(x => this.classes.add(x)),
      remove: (...xs) => xs.forEach(x => this.classes.delete(x)),
      contains: x => this.classes.has(x),
      toggle: (x, force) => { const yes = force ?? !this.classes.has(x); yes ? this.classes.add(x) : this.classes.delete(x); return yes; }
    };
  }
  set innerHTML(value) { this.html = value; this.children = []; this.parsedTabs = null; }
  get innerHTML() { return this.html || ''; }
  set className(value) { this.classes = new Set(value.split(/\s+/)); }
  get className() { return [...this.classes].join(' '); }
  append(...xs) { this.children.push(...xs); xs.forEach(x => { x.parent = this; }); }
  appendChild(x) { this.append(x); return x; }
  prepend(x) { this.children.unshift(x); x.parent = this; }
  replaceChildren(...xs) { this.innerHTML = ''; this.append(...xs); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); }
  setAttribute(key, value) { this[key] = value; }
  getAttribute(key) { return this[key]; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  querySelectorAll(selector) {
    if (selector !== '[data-calendar-type]') return [];
    return this.parsedTabs ||= [...this.innerHTML.matchAll(/<button[^>]*data-calendar-type="([^"]+)"[^>]*aria-pressed="([^"]+)"[^>]*>(.*?)<\/button>/g)].map(match => {
      const button = new Element('', 'button'); button.dataset.calendarType = match[1];
      button['aria-pressed'] = match[2]; button.textContent = match[3]; return button;
    });
  }
  querySelector() { return null; }
  closest() { return null; }
  // Deterministic content measurement; browser geometry remains a separate deployment check.
  getBoundingClientRect() { return { height: 100, width: 220 }; }
  focus() {}
  click() { (this.handlers.click || []).forEach(fn => fn({ target: this, stopPropagation() {}, preventDefault() {} })); }
}
const elements = new Map();
const get = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
const network = [], storageWrites = [], dataWrites = [];
const forbidden = kind => (...args) => { network.push([kind, ...args]); throw new Error(`${kind}: live service forbidden`); };
const storage = {
  getItem() { return null; },
  setItem(...args) { storageWrites.push(['set', ...args]); },
  removeItem(...args) { storageWrites.push(['remove', ...args]); }
};
const context = {
  console, Date, URLSearchParams, AbortController, Blob, crypto: require('node:crypto').webcrypto,
  location: { hostname: 'offline.invalid', search: '' },
  document: { getElementById: get, createElement: tag => new Element('', tag), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, body: new Element('body'), hidden: false },
  sessionStorage: storage, localStorage: storage,
  setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
  fetch: forbidden('fetch'), XMLHttpRequest: forbidden('XHR'), WebSocket: forbidden('WebSocket'),
  addEventListener() {}, matchMedia() { return { matches: false }; }, confirm() { return false; }
};
context.window = context;
context.__dataWrite = (...args) => { dataWrites.push(args); throw new Error('Calendar/roster write forbidden'); };
vm.createContext(context);
const run = code => vm.runInContext(code, context);
run(source);
// The unmodified app always writes its session-only client ID at startup; it is not event data.
assert.equal(storageWrites.length, 1);
assert.deepEqual(storageWrites[0].slice(0, 2), ['set', 'wc_firebase_client_id']);
storageWrites.length = 0;
run('sendCalendarWrite = __dataWrite; persistAllData = __dataWrite; pushEventToGoogleCalendar = __dataWrite; runCloudSyncWrite = __dataWrite;');
const feedTypes = require('../apps-script/Code.gs').CONFIG.TYPES;
const base = { date: '2026-12-13', endDate: '2026-12-13', venues: ['2F'], allDay: false, updated: 'offline-v1', hasRemark: false };
const bookings = ['10:00', '10:15', '10:45', '22:00', '23:45'].map((startTime, index) => ({
  ...base, id: `synthetic-titanic-${index + 1}`, title: `鐵達尼體驗預約｜${index + 1}人`,
  startTime, endTime: '', type: 'Visit', styleVisit: true,
  description: 'SYNTHETIC_PRIVATE_DESCRIPTION', guests: ['SYNTHETIC_PRIVATE_GUEST']
}));
const unrelated = [
  { ...base, id: 'regular-event', title: '一般活動', type: 'Event', startTime: '12:00', endTime: '13:00' },
  { ...base, id: 'regular-course', title: '一般課程', type: 'Course', startTime: '13:00', endTime: '14:00' },
  { ...base, id: 'visit-start-only', title: '場地體驗預約｜2人', type: 'Visit', startTime: '14:00', endTime: '' },
  { ...base, id: 'reservation-alias', title: '普通 booking', type: 'Reservation', startTime: '15:00', endTime: '16:00' },
  { ...base, id: 'notice-all-day', title: '全日通知', type: 'Notice', allDay: true, startTime: '', endTime: '' },
  { ...base, id: 'regular-misc', title: '其他事項', type: 'Misc', startTime: '16:00', endTime: '17:00' },
  { ...base, id: 'legacy-other', title: '原有 Other 活動', type: 'Other', startTime: '17:00', endTime: '18:00' }
];
freeze(bookings); freeze(unrelated);
const rawBaseline = JSON.stringify([bookings, unrelated]);
const bookingIds = bookings.map(ev => ev.id);
const walk = element => [element, ...element.children.flatMap(walk)];
const cards = () => walk(get('timeline-grid')).filter(element => element.classes.has('timeline-event-card'));
const ids = () => plain(run('getVisibleCalendarEvents().map(ev => ev.id)'));
const tab = key => get('calendar-type-filter-tabs').querySelectorAll('[data-calendar-type]').find(button => button.dataset.calendarType === key);
const usePayload = events => {
  context.__payload = { types: plain(feedTypes), events };
  run('currentStartDate = parseYMD("2026-12-13"); applyFeedPayload(__payload);');
  run('getAllEvents()').forEach(freeze);
  run('renderCurrentView();');
};
const time = ev => { context.__event = ev; return run('formatEventTime(__event)'); };
const interval = ev => { context.__event = ev; return plain(run('getTimelineEventInterval(__event)')); };
const style = ev => { context.__event = ev; return plain(run('getTypeStyle(__event)')); };
usePayload(bookings);
const normalizedBaseline = JSON.stringify(plain(run('getAllEvents()')));
assert.equal(cards().length, 5);
assert.deepEqual(cards().map(card => card.dataset.evId), bookingIds);
assert.deepEqual(ids(), bookingIds);
assert.equal(tab('Other').textContent, 'Titanic');
assert.equal(tab('all')['aria-pressed'], 'true');
assert.equal(run('EVENT_TYPES.length'), 6);
pass('five immutable synthetic start-only Titanic bookings render as five seven-day cards under All');
for (const [index, ev] of bookings.entries()) {
  const card = cards().find(element => element.dataset.evId === ev.id);
  assert.equal(style(ev).key, 'Other'); assert.equal(style(ev).hex, '#FACC15');
  assert.equal(card.style.backgroundColor, '#FEF9C3'); assert.equal(card.style.borderLeftColor, '#FACC15');
  const displayed = walk(card).find(element => element.classes.has('timeline-event-time')).textContent;
  assert.equal(displayed, time(ev));
  assert.match(displayed, /預設45分鐘/);
  assert.equal(interval(ev).end - interval(ev).start, 45);
  assert.equal(run(`getAllEvents()[${index}].endTime`), '');
  assert.equal(run(`getAllEvents()[${index}].type`), 'Visit');
  assert.ok(!card['aria-label'].includes('PRIVATE'));
}
assert.equal(time(bookings[0]), '10:00 - 10:45（預設45分鐘）');
assert.equal(time(bookings[3]), '22:00 - 22:45（預設45分鐘）');
assert.equal(time(bookings[4]), '23:45 - 翌日 00:30（預設45分鐘）');
pass('shared 45-minute display helper supplies yellow Titanic cards and overnight labels, without changing blank endTime/type');
assert.equal(run('currentTimelinePresentation.range.endHour'), 24);
const column = run('currentTimelinePresentation.columns.get("2026-12-13|2F")');
assert.equal(column.width, 440);
assert.deepEqual(plain(column.positioned.slice(0, 3).map(row => row.colIndex)), [0, 1, 0]);
for (const card of cards()) {
  assert.ok(Number.parseFloat(card.style.height) >= 104, 'content-sized rows must fit the measured card');
  assert.ok(Number.parseFloat(card.style.top) >= 0);
  assert.ok(Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height) <= Number.parseFloat(card.parent.style.height));
  assert.equal(card.style.width, '214px');
}
assert.ok(walk(get('timeline-grid')).some(element => element.dataset.timelineHour === '22'));
assert.ok(walk(get('timeline-grid')).some(element => element.dataset.timelineHour === '23'));
pass('overlapping defaults use separate lanes; exact touching endpoints reuse lanes; late/overnight cards fit stretched rows through 24:00');
tab('Other').click();
assert.deepEqual(ids(), bookingIds); assert.equal(cards().length, 5);
tab('all').click(); tab('Visit').click();
assert.deepEqual(ids(), []); assert.equal(cards().length, 0);
tab('all').click();
assert.deepEqual(ids(), bookingIds); assert.equal(cards().length, 5);
pass('actual Titanic/All/Visit button clicks include all five bookings only in Titanic or All');
run('activeMainView = "agenda"; renderCurrentView();');
assert.equal([...get('agenda-list').innerHTML.matchAll(/data-ev-id=/g)].length, 5);
assert.ok(get('agenda-list').innerHTML.includes('10:45'));
assert.ok(get('agenda-list').innerHTML.includes('翌日 00:30'));
run('activeMainView = "month"; renderCurrentView();');
const monthText = get('month-grid').children.map(element => element.innerHTML).join('');
assert.equal([...monthText.matchAll(/data-ev-id=/g)].length, 5);
assert.ok(monthText.includes('10:00 - 10:45（預設45分鐘）'));
assert.ok(monthText.includes('翌日 00:30'));
assert.ok(!monthText.includes('SYNTHETIC_PRIVATE'));
assert.ok(!get('agenda-list').innerHTML.includes('SYNTHETIC_PRIVATE'));
run('activeMainView = "7day"; renderCurrentView();');
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), normalizedBaseline);
pass('timeline, agenda, month and accessible labels share the default; rerenders retain original metadata and never expose synthetic private fields');
usePayload([...bookings, ...unrelated]);
const mixedBaseline = JSON.stringify(plain(run('getAllEvents()')));
assert.equal(cards().length, 11);
assert.equal(walk(get('timeline-grid')).filter(element => element.classes.has('timeline-allday-chip')).length, 1);
for (const ev of unrelated) assert.equal(style(ev).key, ev.type === 'Reservation' ? 'Visit' : ev.type);
for (const title of ['鐵達尼體驗預約', '鐵達尼體驗預約｜0人', '鐵達尼體驗預約｜2人備註', '前綴鐵達尼體驗預約｜2人', '鐵達尼體驗預約|2人', '鐵達尼體驗預約｜N人', '鐵達尼展覽 booking', '普通體驗預約｜2人']) {
  const ev = { ...base, type: 'Visit', title, startTime: '10:00', endTime: '' };
  assert.equal(style(ev).key, 'Visit', title);
  assert.equal(time(ev), '10:00（未提供結束時間）', title);
}
assert.equal(style({ type: 'Course', title: '不是鐵達尼預約 booking' }).key, 'Course');
assert.equal(style({ type: 'unrecognized' }).key, 'Other');
pass('all unrelated types and Reservation compatibility remain; partial/generic booking titles do not become Titanic or receive durations');
tab('Other').click();
assert.deepEqual(ids().sort(), [...bookingIds, 'legacy-other'].sort()); assert.equal(cards().length, 6);
tab('all').click(); tab('Visit').click();
assert.deepEqual(ids(), ['visit-start-only', 'reservation-alias']);
assert.deepEqual(cards().map(card => card.dataset.evId), ['visit-start-only', 'reservation-alias']);
assert.equal(time(unrelated[2]), '14:00（未提供結束時間）');
assert.equal(interval(unrelated[2]).end - interval(unrelated[2]).start, 1);
assert.equal(unrelated[2].endTime, '');
assert.equal(cards()[0].style.borderLeftColor, style(unrelated[2]).hex);
tab('Other').click(); assert.equal(ids().length, 8);
tab('all').click(); assert.equal(ids().length, 12);
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), mixedBaseline);
pass('mixed Titanic/Visit filters keep existing Other and union behavior; unrelated start-only Visit renders a layout-only marker with no displayed end');
const explicit = freeze({ ...bookings[0], id: 'explicit-staff-end', endTime: '11:30' });
assert.equal(time(explicit), '10:00 - 11:30');
assert.deepEqual(interval(explicit), { start: 600, end: 690 });
assert.equal(time(unrelated[0]), '12:00 - 13:00');
assert.equal(time(unrelated[4]), '全日');
assert.equal(interval(unrelated[4]), null);
assert.equal(interval({ ...bookings[0], startTime: '00:00', endTime: '' }).end, 45);
assert.deepEqual(interval({ ...unrelated[0], startTime: '23:00', endTime: '24:00' }), { start: 1380, end: 1440 });
pass('staff-provided explicit ends are authoritative; normal timing, all-day, midnight start and 24:00 end retain their meaning');
const edgeCases = [
  ['invalid-hour', '25:00', ''], ['invalid-minute', '10:60', ''], ['invalid-start-boundary', '24:00', ''],
  ['short-clock', '9:00', ''], ['missing-start', '', ''], ['invalid-end-hour', '10:00', '25:00'],
  ['invalid-end-minute', '10:00', '11:60'], ['zero-duration', '10:00', '10:00'], ['reversed', '10:00', '09:00']
].map(([id, startTime, endTime]) => ({ ...bookings[0], id, startTime, endTime }));
for (const ev of edgeCases) assert.equal(interval(ev), null, ev.id);
const early = { ...unrelated[2], id: 'early-single-point', startTime: '09:00' };
const late = { ...unrelated[2], id: 'late-single-point', startTime: '22:00' };
usePayload([explicit, early, late, unrelated[4], ...edgeCases]);
assert.deepEqual(cards().map(card => card.dataset.evId).sort(), ['early-single-point', 'explicit-staff-end', 'late-single-point']);
assert.equal(run('currentTimelinePresentation.range.startHour'), 9);
assert.equal(run('currentTimelinePresentation.range.endHour'), 23);
assert.equal(walk(get('timeline-grid')).filter(element => element.classes.has('timeline-allday-chip')).length, 1);
pass('invalid/missing/reversed times never render; early and exactly-22:00 start-only markers extend the grid safely; all-day stays outside it');
context.__bounded = [{ ...bookings[0], id: 'clipped-at-end', startTime: '21:50' }, { ...bookings[0], id: 'outside-range', startTime: '22:00' }];
run('currentTimelinePresentation = buildTimelinePresentation(__bounded, ["2026-12-13"], {startHour:10,endHour:22});');
const bounded = run('createTimelineFloorColumn("2026-12-13", "2F", "", {startHour:10,endHour:22}, currentTimelinePresentation)');
const boundedCards = walk(bounded).filter(element => element.classes.has('timeline-event-card'));
assert.equal(boundedCards.length, 1);
assert.equal(boundedCards[0].dataset.evId, 'clipped-at-end');
assert.ok(Number.parseFloat(boundedCards[0].style.height) >= 104);
assert.ok(Number.parseFloat(boundedCards[0].style.top) + Number.parseFloat(boundedCards[0].style.height) <= Number.parseFloat(bounded.style.height));
assert.ok(Number.isFinite(run('currentTimelinePresentation.totalHeight')));
pass('explicit 22:00 clipping excludes boundary starts and stretches the visible part without negative/overflowing card geometry');
assert.equal(JSON.stringify([bookings, unrelated]), rawBaseline);
usePayload(bookings);
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), normalizedBaseline);
assert.equal(run('getAllEvents().every(ev => ev.endTime === "" && ev.type === "Visit" && !Object.hasOwn(ev, "_col"))'), true);
assert.equal(run('ILAB_TEST_MODE'), false);
assert.equal(run('FORMAL_FEED'), true);
assert.deepEqual(network, []); assert.deepEqual(storageWrites, []); assert.deepEqual(dataWrites, []);
assert.equal(context.document.body.children.length, 0);
assert.ok(!walk(get('timeline-grid')).some(element => element.textContent.includes('SYNTHETIC_PRIVATE')));
pass('five IDs/raw fixtures/feed records remain unchanged; zero rendering Calendar/roster/storage writes, zero network calls, no private metadata rendered');

// Private fixtures are deliberately synthetic; never copy customer phone/email into Git.
context.__privateRemark = [
  '預約編號：SYNTHETIC-ID', '姓名：SYNTHETIC-NAME', '電話：+85200000000',
  '電郵：synthetic@example.invalid', '日期／時間：2026-12-13 10:00（香港時間）',
  '人數：2', '結束時間未提供', '鐵達尼號沉浸式體驗 × 2位｜HK$760.00',
  'Titanic 香水 × 1件｜HK$100.00', '合計：HK$860.00'
].join('\r\n');
const summary = plain(run('parseTitanicBookingRemark(__privateRemark, "鐵達尼體驗預約｜1人")'));
assert.deepEqual(summary, {
  event: '鐵達尼號沉浸式體驗', phone: '+85200000000', quantity: '2',
  text: '鐵達尼號沉浸式體驗｜00000000｜ x2'
});
assert.equal(run('parseTitanicBookingRemark("", "鐵達尼體驗預約｜1人")'), null);
assert.equal(run('parseTitanicBookingRemark("電話：0000 0000", "鐵達尼體驗預約｜3人").quantity'), '3');
assert.equal(run('parseTitanicBookingRemark("人數：1", "鐵達尼體驗預約｜1人").phone'), '');
assert.equal(run('parseTitanicBookingRemark("Event: Titanic Experience\\nPhone Number: +85200000000\\nParticipants: 4").text'),
  'Titanic Experience｜00000000｜ x4');
for (const phone of ['0000 0000', '85200000000', '+852 0000-0000', '(+852) 0000 0000']) {
  context.__phoneRemark = `Event: Titanic Experience\n電話：${phone}\n人數：1`;
  assert.equal(run('parseTitanicBookingRemark(__phoneRemark).text'), 'Titanic Experience｜00000000｜ x1');
  assert.equal(run('parseTitanicBookingRemark(__phoneRemark).phone'), phone, 'Original phone is never rewritten');
}
assert.equal(run('parseTitanicBookingRemark("Event: Titanic Experience\\nPhone: +44 7700 900000\\n人數：1").text'),
  'Titanic Experience｜+44 7700 900000｜ x1');
assert.equal(run('parseTitanicBookingRemark("人數：1", "鐵達尼體驗預約｜1人").text'), '鐵達尼體驗預約｜未提供｜ x1');
assert.equal(run('parseTitanicBookingRemark("人數：0", "鐵達尼體驗預約｜3人").quantity'), '3');
assert.ok(!summary.text.includes('香水')); assert.ok(!summary.text.includes('SYNTHETIC-NAME'));
assert.ok(!summary.text.includes('example.invalid')); assert.ok(!summary.text.includes('HK$'));
pass('labelled private remark parser selects booked experience, exact phone and headcount, excluding add-ons/identity/prices; missing fields never invented');

const withNotes = { ...bookings[0], hasRemark: true, remark: context.__privateRemark, phone: '+85200000000' };
usePayload([withNotes]);
assert.equal(run('getTitanicBookingSummary(getAllEvents()[0])'), null);
assert.ok(!cards()[0]['aria-label'].includes('00000000'));
run('remarkCache.set(remarkKey(getAllEvents()[0]), __privateRemark);');
assert.equal(run('getTitanicBookingSummary(getAllEvents()[0])'), null, 'Cached remark still requires approved auth');
run('const originalApprovedCloudUser = approvedCloudUser; approvedCloudUser = () => true; renderCurrentView();');
assert.equal(walk(cards()[0]).find(element => element.classes.has('event-card-title')).textContent, summary.text);
assert.ok(cards()[0]['aria-label'].includes(summary.text));
assert.ok(cards()[0].title.includes(summary.text));
assert.ok(!walk(cards()[0]).some(element => element.classes.has('timeline-event-remark')),
  'Titanic cards show concise summary; full original notes remain in the editor');
assert.equal(run('getTitanicBookingSummary({type:"Visit",title:"普通預約"})'), null);
run('activeMainView = "agenda"; renderCurrentView();');
assert.ok(get('agenda-list').innerHTML.includes(summary.text));
run('activeMainView = "month"; renderCurrentView();');
assert.ok(get('month-grid').children.some(element => element.innerHTML.includes(summary.text)));
assert.ok(get('month-grid').children.some(element => element.innerHTML.includes('whitespace-normal')));
assert.equal(run('getAllEvents()[0].title'), withNotes.title, 'Display never overwrites source title');
assert.equal(run('getAllEvents()[0].endTime'), '', 'Summary never supplies a write duration');
assert.equal(run('getAllEvents()[0].remark'), undefined, 'Public feed notes are still stripped');
pass('only approved in-memory notes produce matching timeline/accessible/list/month summaries, with wrapping and unchanged Calendar source data');

run('approvedCloudUser = originalApprovedCloudUser; clearPrivateRemarks();');
assert.equal(run('remarkCache.size'), 0);
assert.equal(run('getTitanicBookingSummary(getAllEvents()[0])'), null);
assert.ok(!get('month-grid').children.some(element => element.innerHTML.includes('00000000')));
run('activeMainView = "agenda"; renderCurrentView();');
assert.ok(!get('agenda-list').innerHTML.includes('00000000'));
run('activeMainView = "7day"; renderCurrentView();');
assert.ok(!cards()[0]['aria-label'].includes('00000000'));
assert.deepEqual(network, []); assert.deepEqual(storageWrites, []); assert.deepEqual(dataWrites, []);
assert.equal(JSON.stringify([bookings, unrelated]), rawBaseline);
pass('logout clears summary and private cache; subsequent views reveal no phone, with zero service/storage/Calendar writes');
console.log(`\n${checks} offline Titanic-booking checks passed. Five synthetic IDs only; no real service contacted.`);
