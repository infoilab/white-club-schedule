#!/usr/bin/env node
'use strict';
// Entire inline application runs in a DOM/VM fixture. No browser, SDK or live service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const source = html.split('<script>').at(-1).split('</script>')[0];
const plain = value => JSON.parse(JSON.stringify(value));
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
  prepend(x) { this.children.unshift(x); }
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
  getBoundingClientRect() { return { height: 100, width: 220 }; }
  focus() {}
  click() { (this.handlers.click || []).forEach(fn => fn({ target: this, stopPropagation() {}, preventDefault() {} })); }
}
const elements = new Map();
const get = id => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
const requests = [], storageWrites = [];
const context = {
  console, Date, URLSearchParams, AbortController, Blob, crypto: require('node:crypto').webcrypto,
  location: { hostname: 'offline.invalid', search: '' },
  document: { getElementById: get, createElement: tag => new Element('', tag), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, body: new Element('body'), hidden: false },
  sessionStorage: { getItem() { return null; }, setItem() {} },
  setTimeout() { return 0; }, clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
  fetch(...args) { requests.push(args); throw new Error('Live service forbidden'); },
  addEventListener() {}, matchMedia() { return { matches: false }; }, confirm() { return false; }
};
context.window = context;
context.localStorage = { getItem() { return null; }, setItem(...args) { storageWrites.push(args); }, removeItem() { throw new Error('Storage deletion forbidden'); } };
vm.createContext(context);
const run = code => vm.runInContext(code, context);
run(source);
const feedTypes = require('../apps-script/Code.gs').CONFIG.TYPES;
const fixture = feedTypes.map((type, index) => ({ id: 'fixture-' + type.key, title: 'Filter fixture ' + type.key, type: type.key,
  date: '2026-12-04', endDate: '2026-12-04', startTime: '10:00', endTime: '11:00', allDay: index % 2 === 0,
  venues: ['2F'], updated: 'v1', hasRemark: false }));
fixture.push({ ...fixture[2], id: 'fixture-reservation', type: 'Reservation', title: 'Alias fixture' });
fixture.push({ ...fixture[5], id: 'fixture-multiday', title: 'Multi-day fixture', endDate: '2026-12-06', allDay: true });
context.__payload = { types: plain(feedTypes), events: fixture, capabilities: { typeOnly: true } };
run('currentStartDate = parseYMD("2026-12-04"); applyFeedPayload(__payload); renderCurrentView();');
const baseline = JSON.stringify(plain(run('getAllEvents()')));
const tabs = () => get('calendar-type-filter-tabs').querySelectorAll('[data-calendar-type]');
const tab = key => tabs().find(button => button.dataset.calendarType === key);
const ids = () => plain(run('getVisibleCalendarEvents().map(ev => ev.id)'));
const walk = element => [element, ...element.children.flatMap(walk)];
const setView = view => run(`activeMainView = ${JSON.stringify(view)}; renderCurrentView();`);
const matchCount = (text, regex) => [...text.matchAll(regex)].length;
assert.ok(html.indexOf('id="calendar-type-filter"') > html.indexOf('id="sub-header-bar"'));
assert.ok(html.indexOf('id="calendar-type-filter"') < html.indexOf('id="agenda-view-container"'));
assert.ok(html.indexOf('id="calendar-filter-status-bar"') < html.indexOf('id="calendar-type-filter"'));
assert.ok(!html.split('<header').at(-1).split('</header>')[0].includes('id="calendar-type-filter"'));
assert.equal(tabs().length, 7); assert.equal(tab('all')['aria-pressed'], 'true');
assert.equal(tab('Other').textContent, 'Titanic');
assert.ok(!get('calendar-type-filter-tabs').innerHTML.includes('未分類'));
pass('seven accessible buttons sit in the date/status strip, not the header; default All and Titanic labels');
const titanic = plain(run('getTypeStyle({type:"Other"})'));
assert.equal(titanic.key, 'Other'); assert.equal(titanic.hex, '#FACC15'); assert.equal(titanic.badgeText, '#422006');
assert.equal(titanic.surface, '#FEF9C3'); assert.equal(titanic.text, '#713F12');
assert.equal(run('EVENT_TYPES.find(type => type.key === "Other").label'), 'Titanic');
pass('old Feed labels and grey colors are overridden; bright yellow with dark readable text');
tab('Other').click();
assert.deepEqual(ids(), ['fixture-Other', 'fixture-multiday', 'fixture-multiday__2026-12-05', 'fixture-multiday__2026-12-06']);
assert.equal(tab('Other')['aria-pressed'], 'true'); assert.equal(tab('all')['aria-pressed'], 'false');
const timeline = walk(get('timeline-grid'));
const timedCards = timeline.filter(element => element.classes.has('timeline-event-card'));
assert.deepEqual(timedCards.map(element => element.dataset.evId), ['fixture-Other']);
assert.equal(timedCards[0].style.backgroundColor, titanic.surface);
assert.equal(timedCards[0].style.borderLeftColor, titanic.hex);
assert.equal(walk(timedCards[0]).find(element => element.classes.has('timeline-event-time')).style.color, titanic.badgeText);
const allDay = timeline.filter(element => element.classes.has('timeline-allday-chip'));
assert.equal(allDay.length, 3); assert.ok(allDay.every(element => element.textContent.includes('Multi-day fixture')));
pass('actual button click filters seven-day timed and all-day cards including multi-day continuations');
setView('agenda');
assert.equal(matchCount(get('agenda-list').innerHTML, /data-ev-id=/g), 4);
assert.ok(get('agenda-list').innerHTML.includes('background:#FEF9C3'));
assert.ok(!get('agenda-list').innerHTML.includes('Filter fixture Event'));
setView('month');
const monthHtml = get('month-grid').children.map(element => element.innerHTML).join('');
assert.equal(matchCount(monthHtml, /data-ev-id=/g), 4);
assert.ok(monthHtml.includes('background-color: #FEF9C3'));
assert.ok(monthHtml.includes('color: #713F12'));
pass('agenda and month render the same selection and yellow cards, without nonmatching events');
tab('Visit').click();
assert.ok(ids().includes('fixture-Other')); assert.ok(ids().includes('fixture-Visit')); assert.ok(ids().includes('fixture-reservation'));
assert.ok(!ids().includes('fixture-Event'));
assert.equal(tab('Visit')['aria-pressed'], 'true'); assert.equal(tab('Other')['aria-pressed'], 'true');
pass('multi-selection uses union and preserves Reservation-to-Visit compatibility');
run('searchQuery = "alias"; renderCurrentView();');
assert.deepEqual(ids(), ['fixture-reservation']);
run('searchQuery = "no-match"; activeMainView = "agenda"; currentStartDate = parseYMD("2027-02-10"); renderCurrentView();');
assert.ok(get('agenda-list').innerHTML.includes('沒有符合篩選的活動'));
run('searchQuery = ""; currentStartDate = parseYMD("2026-12-04"); applyFeedPayload(__payload); renderCurrentView();');
assert.equal(tab('Visit')['aria-pressed'], 'true'); assert.equal(tab('Other')['aria-pressed'], 'true');
pass('search combines with types, no-match feedback is clear, dates/feed reload retain selection');
const selectedTabBeforeStatusRefresh = tab('Other');
run('renderLegendBar();');
assert.equal(tab('Other'), selectedTabBeforeStatusRefresh);
assert.equal(tab('Other')['aria-pressed'], 'true');
assert.equal(tab('Visit')['aria-pressed'], 'true');
pass('refreshing the status child does not replace or clear adjacent filter tabs');
setView('roster');
assert.equal(get('calendar-type-filter').classList.contains('hidden'), true);
assert.equal(get('calendar-filter-status-bar').classList.contains('hidden'), true);
setView('7day');
assert.equal(get('calendar-type-filter').classList.contains('hidden'), false);
assert.equal(get('calendar-filter-status-bar').classList.contains('hidden'), false);
assert.equal(tab('Other')['aria-pressed'], 'true');
tab('Visit').click(); tab('Other').click();
assert.equal(tab('all')['aria-pressed'], 'true'); assert.equal(ids().length, run('getAllEvents().length'));
tab('Course').click(); tab('all').click();
assert.equal(tab('all')['aria-pressed'], 'true'); assert.equal(ids().length, run('getAllEvents().length'));
pass('roster is excluded; returning retains state; toggle off last or click All resets');
assert.equal(run('isUntypedEvent({type:"Other"})'), false);
assert.equal(run('isUntypedEvent({type:"Reservation"})'), false);
assert.equal(run('isUntypedEvent({type:"Event"})'), false);
assert.equal(run('isUntypedEvent({type:"unrecognized"})'), true);
assert.equal(run('isUntypedEvent({})'), true);
assert.equal(run('getAttentionEvents().length'), 0);
run('openAttentionModal(); renderLegendBar();');
assert.ok(get('modal-feed-attention').innerHTML.includes('需處理的活動（0）'));
assert.ok(!get('type-legend-bar').innerHTML.includes('id="btn-feed-attention"'));
assert.ok(!html.includes('Titanic（待確認類型）'));
pass('classified Titanic events have no pending warning, modal row, or pending badge');
const makeAttention = (id, type, venueUnclear = false) => ({ ...fixture[5], id, title: id,
  date: '2099-01-01', endDate: '2099-01-01', type, venueUnclear });
const attentionFixture = [
  makeAttention('classified-titanic', 'Other'), makeAttention('classified-course', 'Course'),
  makeAttention('titanic-room', 'Other', true), makeAttention('event-room', 'Event', true),
  makeAttention('unknown-type', 'Unknown'), makeAttention('missing-type', undefined),
  { ...makeAttention('multiday-room', 'Other', true), endDate: '2099-01-03' },
  { ...makeAttention('past-room', 'Other', true), date: '2000-01-01', endDate: '2000-01-01' }
];
context.__attentionPayload = { types: plain(feedTypes), events: attentionFixture };
run('applyFeedPayload(__attentionPayload); renderLegendBar(); openAttentionModal();');
assert.deepEqual(plain(run('getAttentionEvents().map(ev => ev.id)')).sort(),
  ['titanic-room', 'event-room', 'unknown-type', 'missing-type', 'multiday-room'].sort());
assert.ok(get('type-legend-bar').innerHTML.includes('需處理 5'));
assert.ok(get('modal-feed-attention').innerHTML.includes('需處理的活動（5）'));
assert.ok(!get('modal-feed-attention').innerHTML.includes('data-attention-id="classified-titanic"'));
assert.ok(get('modal-feed-attention').innerHTML.includes('未指明 1/F 房間'));
pass('missing/unknown types and genuine venue problems remain; past events and daily clones are excluded');
context.__attentionPayload = { types: plain(feedTypes), events: [makeAttention('confirmed-source', undefined)] };
run('applyFeedPayload(__attentionPayload); renderLegendBar(); openAttentionModal();');
assert.equal(run('getAttentionEvents().length'), 1);
context.__attentionPayload.events[0].type = 'Other';
context.__attentionPayload.events[0].updated = 'v2';
run('applyFeedPayload(__attentionPayload); renderLegendBar(); openAttentionModal();');
assert.equal(run('getAttentionEvents().length'), 0);
assert.ok(get('modal-feed-attention').innerHTML.includes('需處理的活動（0）'));
assert.ok(!get('type-legend-bar').innerHTML.includes('id="btn-feed-attention"'));
run('applyFeedPayload(__payload); renderCurrentView();');
pass('a confirmed Titanic classification clears the pending count and stays cleared after Feed refresh');
assert.equal(JSON.stringify(plain(run('getAllEvents()'))), baseline);
assert.equal(requests.length, 0); assert.equal(storageWrites.length, 0);
assert.equal(run('CALENDAR_FEED_URL'), 'https://script.google.com/macros/s/AKfycbz71B1TpoHOZXEqw55g_cL9pwiBi68fi4cUpl1jR_gUwV37pp1-8iG8FDzmbpq8B7Sm/exec');
assert.equal(run('ILAB_TEST_MODE'), false);
assert.equal(run('isUntypedEvent({type:"Other"})'), false);
assert.equal(run('getTypeStyle({type:"unrecognized"}).key'), 'Other');
pass('no event mutation, storage write, live requests or sync changes; Other compatibility remains');
console.log(`\n${checks} offline calendar-type-filter checks passed. No real service contacted.`);
