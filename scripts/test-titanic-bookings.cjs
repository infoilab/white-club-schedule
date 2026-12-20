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
const privateRemark = [
  '預約編號：TT-SYNTHETIC-ALL', '姓名：SYNTHETIC-NAME', '電話：00000000',
  '電郵：synthetic@example.invalid', '日期／時間：2026-12-13 10:00（香港時間）',
  '人數：1', '結束時間未提供', '鐵達尼號沉浸式體驗 × 2位｜HK$600.00',
  '頭等艙餐飲體驗 × 2人｜HK$160.00',
  'Titanic 香水 × 1件｜HK$100.00', '合計：HK$860.00'
].join('\r\n');
const parseRemark = (remark, title = '') => {
  context.__parseRemark = remark; context.__parseTitle = title;
  return plain(run('parseTitanicBookingRemark(__parseRemark, __parseTitle)'));
};
const summary = parseRemark(privateRemark, '鐵達尼體驗預約｜1人');
const expectedSummaryText = '鐵達尼號沉浸式體驗 ｜頭等艙餐飲體驗 ｜Titanic 香水 × 1件 ｜人數：x1 ｜合計：HK$860.00';
assert.deepEqual(summary, {
  event: '鐵達尼號沉浸式體驗',
  items: ['鐵達尼號沉浸式體驗', '頭等艙餐飲體驗', 'Titanic 香水 × 1件'],
  total: 'HK$860.00', phone: '00000000', quantity: '1', text: expectedSummaryText
});
for (const privateValue of ['00000000', 'SYNTHETIC-NAME', 'example.invalid', 'TT-SYNTHETIC-ALL', 'HK$600.00', 'HK$160.00', 'HK$100.00', '× 2']) {
  assert.ok(!summary.text.includes(privateValue), privateValue);
}
pass('all three purchased products appear in exact source order with labelled x1 headcount and raw total; phone/identity/item prices stay hidden');

const diningRemark = '預約編號：TT-SYNTHETIC-DINING\n電話：00000000\n人數：3\n頭等艙餐飲體驗 × 3位｜HK$240.00\n合計：HK$240.00';
const perfumeRemark = '預約編號：TT-SYNTHETIC-PERFUME\n電話：00000000\nTitanic 香水 × 2瓶｜HK$200.00\n合計：HK$200.00';
assert.deepEqual(parseRemark(diningRemark), {
  event: '頭等艙餐飲體驗', items: ['頭等艙餐飲體驗'], total: 'HK$240.00',
  phone: '00000000', quantity: '3', text: '頭等艙餐飲體驗 ｜人數：x3 ｜合計：HK$240.00'
});
assert.deepEqual(parseRemark(perfumeRemark, '鐵達尼體驗預約｜4人'), {
  event: 'Titanic 香水', items: ['Titanic 香水 × 2瓶'], total: 'HK$200.00',
  phone: '00000000', quantity: '4', text: 'Titanic 香水 × 2瓶 ｜人數：x4 ｜合計：HK$200.00'
});
for (const remark of [diningRemark, perfumeRemark]) assert.ok(!parseRemark(remark).text.includes('沉浸式'), 'Never invent an experience');
for (const unit of ['件', '份', '瓶', '套']) {
  const result = parseRemark(`Titanic 商品 × 3${unit}｜HK$12.34`);
  assert.deepEqual(result.items, [`Titanic 商品 × 3${unit}`]);
  assert.equal(result.text, `Titanic 商品 × 3${unit} ｜人數：未提供`);
  assert.equal(result.total, '');
}
for (const unit of ['位', '人']) assert.equal(parseRemark(`頭等艙餐飲體驗 × 2${unit}｜HK$80.00`).text, '頭等艙餐飲體驗 ｜人數：未提供');
pass('pure dining and pure perfume stay pure; item quantities never substitute for missing headcount, and no total is invented');

const allThreeX1 = parseRemark('人數：1\n鐵達尼號沉浸式體驗 × 2位｜HK$600.00\n頭等艙餐飲體驗 × 2人｜HK$160.00\nTitanic 香水 × 1件｜HK$100.00\n合計：HK$860.00');
assert.equal(allThreeX1.text, '鐵達尼號沉浸式體驗 ｜頭等艙餐飲體驗 ｜Titanic 香水 × 1件 ｜人數：x1 ｜合計：HK$860.00');
const labelledCountWins = parseRemark('人數：2\n鐵達尼號沉浸式體驗 × 9位\nTitanic 香水 × 7瓶', '鐵達尼體驗預約｜8人');
assert.equal(labelledCountWins.quantity, '2');
assert.equal(labelledCountWins.text, '鐵達尼號沉浸式體驗 ｜Titanic 香水 × 7瓶 ｜人數：x2');
const unknownCount = parseRemark('Titanic 香水 × 7瓶');
assert.equal(unknownCount.text, 'Titanic 香水 × 7瓶 ｜人數：未提供');
const countWithoutTotal = parseRemark('人數：1\n鐵達尼號沉浸式體驗 × 2位\n頭等艙餐飲體驗 × 2人\nTitanic 香水 × 1件');
assert.equal(countWithoutTotal.text, '鐵達尼號沉浸式體驗 ｜頭等艙餐飲體驗 ｜Titanic 香水 × 1件 ｜人數：x1');
pass('all-three x1, labelled headcount precedence, title fallback over product quantity, unknown count, and count without total are explicit');

for (const remark of ['', '  \r\n ', '電話：00000000', '人數：2', '合計：HK$860.00', '預約編號：TT-SYNTHETIC-EMPTY\n合計：HK$999.99', 'Titanic 香水｜HK$100.00']) {
  assert.equal(parseRemark(remark, '鐵達尼體驗預約｜3人'), null, remark || '<empty>');
}
assert.deepEqual(parseRemark('Event: Titanic Experience\nPhone Number: 00000000\nParticipants: 4'), {
  event: 'Titanic Experience', items: ['Titanic Experience'], total: '',
  phone: '00000000', quantity: '4', text: 'Titanic Experience ｜人數：x4'
});
assert.equal(parseRemark('活動：頭等艙餐飲體驗\n合計：HK$17.23').text, '頭等艙餐飲體驗 ｜人數：未提供 ｜合計：HK$17.23');
assert.equal(parseRemark('Event: Explicit fallback\nTitanic 香水 × 1件｜HK$100.00').event, 'Titanic 香水', 'First purchased item overrides Event label');
assert.deepEqual(parseRemark('Event: Explicit fallback\nTitanic 香水 × 1件｜HK$100.00').items, ['Titanic 香水 × 1件']);
assert.equal(parseRemark('人數：0\nEvent: Titanic Experience', '鐵達尼體驗預約｜3人').quantity, '3');
assert.equal(parseRemark('Event: Titanic Experience').phone, '');
assert.equal(parseRemark('Event: Titanic Experience').quantity, '');
for (const phone of ['00000000', '0000 0000', '+852 0000-0000', '(+852) 0000 0000']) {
  const result = parseRemark(`Event: Titanic Experience\n電話：${phone}\n人數：1`);
  assert.equal(result.phone, phone, 'Original labelled phone is never rewritten');
  assert.equal(result.text, 'Titanic Experience ｜人數：x1');
}
pass('empty/metadata-only/total-only notes return null; explicit Event is only an item fallback and labelled phone/headcount remain original metadata');

const reordered = parseRemark('Titanic 香水 × 1件｜HK$100.00\n頭等艙餐飲體驗 × 2人｜HK$160.00\n鐵達尼號沉浸式體驗 × 2位｜HK$600.00\n合計：HK$941.27');
assert.deepEqual(reordered.items, ['Titanic 香水 × 1件', '頭等艙餐飲體驗', '鐵達尼號沉浸式體驗']);
assert.equal(reordered.event, 'Titanic 香水');
assert.equal(reordered.total, 'HK$941.27');
assert.equal(reordered.text, 'Titanic 香水 × 1件 ｜頭等艙餐飲體驗 ｜鐵達尼號沉浸式體驗 ｜人數：未提供 ｜合計：HK$941.27');
assert.equal(parseRemark(privateRemark.replace('合計：HK$860.00', '')).text, `${summary.items.join(' ｜')} ｜人數：x1`);
assert.equal(parseRemark('合計：HK$1234.56\nTitanic 香水 × 1件｜HK$100.00').text, 'Titanic 香水 × 1件 ｜人數：未提供 ｜合計：HK$1234.56');
pass('all purchased items preserve arbitrary source order; totals are copied verbatim, not fixed to HK$860.00 or computed from item prices');

const escapeExpected = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const unsafeName = '<img src=x onerror="SYNTHETIC_XSS"> & "Titanic" \'test\'';
const unsafeRemark = `預約編號：TT-SYNTHETIC-XSS\n電話：00000000\n${unsafeName} × 1件｜HK$100.00\n合計：HK$123.45`;
const unsafeText = `${unsafeName} × 1件 ｜合計：HK$123.45`;
const privateEvents = freeze([
  { ...bookings[0], hasRemark: true, remark: privateRemark, phone: '00000000', email: 'synthetic@example.invalid' },
  { ...bookings[1], id: 'synthetic-original-dining', title: '頭等艙餐飲體驗（原始標題）', hasRemark: true, remark: diningRemark },
  { ...bookings[2], id: 'synthetic-original-perfume', title: 'Titanic 香水（原始標題）', hasRemark: true, remark: perfumeRemark },
  { ...bookings[3], id: 'synthetic-xss', hasRemark: true, remark: unsafeRemark }
]);
const privateRawBaseline = JSON.stringify(privateEvents);
usePayload(privateEvents);
const privateNormalizedBaseline = JSON.stringify(plain(run('getAllEvents()')));
context.__privateNotes = Object.fromEntries(privateEvents.map(ev => [ev.id, ev.remark]));
run('getAllEvents().forEach(ev => remarkCache.set(remarkKey(ev), __privateNotes[ev.id]));');
const viewHTML = view => view === 'agenda' ? get('agenda-list').innerHTML : get('month-grid').children.map(element => element.innerHTML).join('');
const renderView = view => { context.__view = view; run('activeMainView = __view; renderCurrentView();'); };
for (const view of ['7day', 'agenda', 'month']) {
  renderView(view);
  assert.equal(run('getAllEvents().every(ev => getTitanicBookingSummary(ev) === null)'), true, 'Cached notes require approved authentication');
  if (view === '7day') {
    for (const ev of privateEvents) assert.equal(walk(cards().find(card => card.dataset.evId === ev.id)).find(element => element.classes.has('event-card-title')).textContent, ev.title);
  } else for (const ev of privateEvents) assert.ok(viewHTML(view).includes(escapeExpected(ev.title)));
  const displayed = view === '7day' ? walk(get('timeline-grid')).map(element => `${element.textContent} ${element['aria-label'] || ''} ${element.title || ''}`).join('\n') : viewHTML(view);
  for (const secret of ['00000000', 'HK$860.00', 'SYNTHETIC-NAME', 'SYNTHETIC_XSS']) assert.ok(!displayed.includes(secret), `${view}: ${secret}`);
}
pass('unauthenticated users see original titles in timeline/agenda/month even with populated private cache; no summary/private metadata leaks');

run('const originalApprovedCloudUser = approvedCloudUser; approvedCloudUser = () => true;');
const summaryFor = (ev, remark) => {
  context.__summaryEvent = ev; context.__summaryNote = remark;
  run('remarkCache.set(remarkKey(__summaryEvent), __summaryNote);');
  return plain(run('getTitanicBookingSummary(__summaryEvent)'));
};
const originalTitleEvent = freeze({ ...bookings[0], id: 'synthetic-original-gate', title: '原始 Titanic 商品預約' });
assert.equal(summaryFor(originalTitleEvent, privateRemark).text, expectedSummaryText);
for (const remark of [privateRemark.replace('TT-SYNTHETIC-ALL', 'SYNTHETIC-ID'), privateRemark.replace('預約編號：TT-SYNTHETIC-ALL\r\n', ''), '預約編號：TT-SYNTHETIC-FALLBACK\nEvent: Titanic Experience', '預約編號：TT-SYNTHETIC-EMPTY\n合計：HK$860.00', '預約編號：TT-SYNTHETIC-METADATA\n姓名：SYNTHETIC-NAME × 1件｜HK$100.00', '預約編號：TT-SYNTHETIC-EVENT\nEvent: Titanic Experience × 1位｜HK$100.00']) {
  assert.equal(summaryFor(originalTitleEvent, remark), null, 'Original title requires labelled TT- reservation AND actual quantity product items');
}
assert.equal(summaryFor(bookings[0], privateRemark.replace('TT-SYNTHETIC-ALL', 'SYNTHETIC-ID')).text, expectedSummaryText, 'Exact generic title retains existing eligibility');
assert.equal(summaryFor(bookings[0], 'Event: Titanic Experience').text, 'Titanic Experience ｜人數：x1', 'Exact generic title may use explicit Event fallback');
assert.equal(summaryFor({ ...bookings[0], id: 'synthetic-unrelated-title', title: '普通預約' }, 'Event: Titanic Experience'), null);
assert.equal(style(originalTitleEvent).key, 'Visit');
assert.equal(time(originalTitleEvent), '10:00（未提供結束時間）');
context.__classificationEvent = originalTitleEvent;
assert.equal(run('isTitanicBooking(__classificationEvent)'), false);
pass('authenticated original titles require labelled TT- and quantity products; exact generic title support remains, with classification/default-duration unchanged');

// Restore every display fixture after the eligibility probes; only in-memory synthetic notes are touched.
run('getAllEvents().forEach(ev => remarkCache.set(remarkKey(ev), __privateNotes[ev.id]));');
const displayedSummaries = [expectedSummaryText, '頭等艙餐飲體驗 ｜人數：x3 ｜合計：HK$240.00', 'Titanic 香水 × 2瓶 ｜人數：未提供 ｜合計：HK$200.00', `${unsafeName} × 1件 ｜人數：x4 ｜合計：HK$123.45`];
for (const view of ['7day', 'agenda', 'month']) {
  renderView(view);
  for (const [index, ev] of privateEvents.entries()) {
    assert.equal(summaryFor(ev, ev.remark).text, displayedSummaries[index]);
    if (view === '7day') {
      const card = cards().find(element => element.dataset.evId === ev.id);
      const title = walk(card).find(element => element.classes.has('event-card-title'));
      assert.equal(title.textContent, displayedSummaries[index]);
      assert.equal(title.innerHTML, '', 'Timeline title uses textContent, never an HTML sink');
      assert.ok(card['aria-label'].includes(displayedSummaries[index]));
      assert.ok(card.title.includes(displayedSummaries[index]));
      assert.ok(!walk(card).some(element => element.classes.has('timeline-event-remark')), 'Full private notes stay out of summary cards');
    } else assert.ok(viewHTML(view).includes(escapeExpected(displayedSummaries[index])), `${view}: ${ev.id}`);
  }
  if (view !== '7day') {
    const markup = viewHTML(view);
    assert.ok(markup.includes('&lt;img src=x onerror=&quot;SYNTHETIC_XSS&quot;&gt; &amp; &quot;Titanic&quot; &#39;test&#39;'));
    assert.ok(!markup.includes(unsafeName));
    assert.ok(!/<img\b|<script\b/i.test(markup), 'Product markup must not become executable HTML');
  }
  const displayed = view === '7day' ? walk(get('timeline-grid')).map(element => `${element.textContent} ${element['aria-label'] || ''} ${element.title || ''}`).join('\n') : viewHTML(view);
  for (const secret of ['00000000', 'SYNTHETIC-NAME', 'example.invalid', '預約編號']) assert.ok(!displayed.includes(secret), `${view}: ${secret}`);
}
assert.ok(viewHTML('month').includes('whitespace-normal'));
assert.equal(JSON.stringify(privateEvents), privateRawBaseline);
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), privateNormalizedBaseline);
assert.equal(run('getAllEvents().every(ev => ev.endTime === "" && ev.type === "Visit" && ev.remark === undefined && ev.description === undefined && ev.guests === undefined)'), true);
pass('approved all-product/pure-product summaries agree across all three views and accessible labels; agenda/month escape XSS and timeline uses textContent; source metadata stays immutable');

run('approvedCloudUser = originalApprovedCloudUser; clearPrivateRemarks();');
assert.equal(run('remarkCache.size'), 0);
for (const view of ['month', 'agenda', '7day']) {
  renderView(view);
  assert.equal(run('getAllEvents().every(ev => getTitanicBookingSummary(ev) === null)'), true);
  const displayed = view === '7day' ? walk(get('timeline-grid')).map(element => `${element.textContent} ${element['aria-label'] || ''} ${element.title || ''}`).join('\n') : viewHTML(view);
  for (const secret of ['00000000', 'HK$860.00', 'HK$240.00', 'HK$200.00', 'HK$123.45', 'SYNTHETIC_XSS', 'SYNTHETIC-NAME']) assert.ok(!displayed.includes(secret), `${view}: ${secret}`);
  for (const ev of privateEvents) {
    if (view === '7day') assert.equal(walk(cards().find(card => card.dataset.evId === ev.id)).find(element => element.classes.has('event-card-title')).textContent, ev.title);
    else assert.ok(viewHTML(view).includes(escapeExpected(ev.title)));
  }
}
assert.deepEqual(network, []); assert.deepEqual(storageWrites, []); assert.deepEqual(dataWrites, []);
assert.equal(JSON.stringify([bookings, unrelated]), rawBaseline);
assert.equal(JSON.stringify(privateEvents), privateRawBaseline);
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), privateNormalizedBaseline);
pass('logout clears private cache and summaries from timeline/agenda/month; raw/feed metadata stay unchanged, with zero network/storage/Calendar/Firebase writes');
console.log(`\n${checks} offline Titanic-booking checks passed. Synthetic fixtures only; no real service contacted.`);
