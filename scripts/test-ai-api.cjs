#!/usr/bin/env node
// Offline real-source AI request/settings regression tests. No live service access.
const fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const between=(a,b)=>html.split(a)[1].split(b)[0];
const extracted={helpers:between('    // BEGIN AI API SHARED HELPERS (offline-test extraction boundary)\n','    // END AI API SHARED HELPERS'),settings:between('    // ==================== VOLINK AI 參數管理 ====================','    // ==================== 香港公眾假期渲染與 AI 查詢 ====================')};

const assert = require('node:assert/strict');
const vm = require('node:vm');
const input = extracted;
const elements = new Map();
function el(id) {
  if (!elements.has(id)) elements.set(id, {
    id, value: '', textContent: '', className: '', disabled: false,
    listeners: {}, classList: { add() {}, remove() {} },
    addEventListener(type, fn) { this.listeners[type] = fn; }
  });
  return elements.get(id);
}
let calls = [];
let handler;
let canvasText = '';
const stored = new Map();
const toasts = [];
const ctx = vm.createContext({
  URL, AbortController, setTimeout, clearTimeout, console, Uint32Array,
  window: { crypto: { getRandomValues(bytes) { bytes[0] = 123456; return bytes; } } },
  document: {
    getElementById: el,
    createElement(type) {
      assert.equal(type, 'canvas');
      return { width: 0, height: 0, getContext() {
        return { fillRect() {}, fillText(text) { canvasText = text; }, fillStyle: '', font: '' };
      }, toDataURL(mime) { assert.equal(mime, 'image/png'); return 'data:image/png;base64,OFFLINE_SYNTHETIC_IMAGE'; } };
    }
  },
  appStorage: { getItem(k) { return stored.get(k) || null; }, setItem(k, v) { stored.set(k, v); } },
  showToast(message) { toasts.push(message); }, updateAiCalendarSetupStatus() {}, safeCreateIcons() {},
  fetch: async (url, options) => {
    calls.push({url, options});
    return handler(url, options);
  }
});
vm.runInContext(input.helpers + '\n' + input.settings, ctx);
const run = code => vm.runInContext(code, ctx);
const good = content => ({ok:true, status:200, text:async () => JSON.stringify({choices:[{finish_reason:'stop', message:{content}}]})});
const request = extra => ctx.requestAiChat({
  baseUrl:'https://api.volink.org/v1', apiKey:'offline-demo-secret', model:'offline-model',
  messages:[{role:'user',content:'offline'}], ...extra
});
let assertions = 0;
function check(value, message) { assert.ok(value, message); assertions++; }
(async () => {
  for (const base of ['https://api.volink.org/v1', ' https://api.volink.org/v1/ ', 'https://api.volink.org/v1/chat/completions', 'https://api.volink.org/v1/chat/completions/']) {
    assert.equal(ctx.normalizeAiChatUrl(base), 'https://api.volink.org/v1/chat/completions'); assertions++;
  }
  assert.equal(ctx.normalizeAiChatUrl('https://api.volink.org'), 'https://api.volink.org/v1/chat/completions'); assertions++;
  assert.equal(ctx.normalizeAiChatUrl('https://provider.example/api/v2/'), 'https://provider.example/api/v2/chat/completions'); assertions++;
  for (const invalid of ['http://provider.example/v1', 'api.volink.org/v1', 'https://provider.example/v1?key=offline-demo-secret', 'https://user:offline-demo-secret@provider.example/v1', 'https://provider.example/v1#abc', 'https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent', 'https://api.anthropic.com/v1/messages', 'https://provider.example/v1/responses']) {
    assert.throws(() => ctx.normalizeAiChatUrl(invalid)); assertions++;
  }
  handler = async () => good('OK');
  let before = calls.length;
  await request();
  check(calls.length === before + 1, 'request must not retry');
  let body = JSON.parse(calls.at(-1).options.body);
  check(body.model === 'offline-model' && body.max_tokens === 4096 && body.stream === false, 'OpenAI body');
  check(calls.at(-1).options.headers.Authorization === 'Bearer offline-demo-secret', 'Bearer auth');
  check(!('credentials' in calls.at(-1).options), 'no credentials: include / CORS wildcard mismatch');
  for (const status of [400,401,403,404,413,429,500,502,503]) {
    handler = async () => ({ok:false,status,text:async () => JSON.stringify({error:{message:'provider echoed offline-demo-secret and Bearer another-private-value'}})});
    before = calls.length;
    await assert.rejects(request(), error => {
      check(error.message.includes(`HTTP ${status}`), 'status diagnostic');
      check(!error.message.includes('offline-demo-secret') && !error.message.includes('another-private-value'), 'key redaction');
      return true;
    });
    check(calls.length === before + 1, 'HTTP failure has no automatic retry');
  }
  handler = async () => { throw new TypeError('unsafe raw URL with offline-demo-secret'); };
  await assert.rejects(request(), error => { check(/CORS/.test(error.message) && !/unsafe|offline-demo-secret/.test(error.message), 'network-CORS diagnostic'); return true; });
  for (const invalid of ['<html>offline-demo-secret</html>', '{}', '{"choices":[]}', '{"choices":[{"message":{"content":""}}]}']) {
    handler = async () => ({ok:true,status:200,text:async () => invalid});
    await assert.rejects(request(), error => { check(!error.message.includes('offline-demo-secret'), 'invalid response is not success or leaked'); return true; });
  }
  handler = async () => good([{type:'text',text:'OK'}]);
  await request(); check(true, 'array text content supported');
  handler = async () => ({ok:true,status:200,text:async () => JSON.stringify({error:{message:'offline-demo-secret'}})});
  await assert.rejects(request(), error => { check(!error.message.includes('offline-demo-secret'), 'HTTP 200 error body rejected'); return true; });
  // Headers arrive immediately; body stalls until AbortSignal fires.
  handler = async (_, options) => ({ok:true,status:200,text:() => new Promise((resolve,reject) => {
    options.signal.addEventListener('abort', () => reject(Object.assign(new Error('abort'), {name:'AbortError'})), {once:true});
  })});
  const started = Date.now();
  await assert.rejects(request({timeoutMs:20}), error => { check(/已停止等待/.test(error.message), 'body read timeout'); return true; });
  check(Date.now()-started < 1000, 'body timeout is bounded');
  handler = async () => good('OK');
  el('cfg-ai-apikey').value = 'offline-demo-secret';
  el('cfg-ai-baseurl').value = 'https://api.volink.org/v1/chat/completions/';
  el('cfg-ai-model').value = 'offline-model';
  await ctx.testAiSettings(false);
  check(/文字連線成功/.test(el('test-ai-result-box').textContent) && /不代表图片|不代表圖片/.test(el('test-ai-result-box').textContent), 'text success does not prove vision');
  check(stored.size === 0, 'test does not silently persist settings');
  handler = async () => good('WC123456');
  await ctx.testAiSettings(true);
  check(canvasText === 'WC123456', 'random probe rendered');
  check(/圖片測試成功/.test(el('test-ai-result-box').textContent), 'vision verifies actual marker');
  body = JSON.parse(calls.at(-1).options.body);
  const parts = body.messages[0].content;
  check(parts[1].type === 'image_url' && parts[1].image_url.url.startsWith('data:image/png'), 'vision sends synthetic image');
  check(!parts[0].text.includes('WC123456'), 'expected marker not leaked in text prompt');
  handler = async () => good('WRONG');
  await ctx.testAiSettings(true);
  check(/尚未確認模型支援圖片/.test(el('test-ai-result-box').textContent), 'wrong image OCR fails');
  check(!el('btn-test-ai-key').disabled && !el('btn-test-ai-vision').disabled, 'test buttons unlocked');
  handler = async () => good('OK');
  const gate = {};
  gate.promise = new Promise(resolve => { gate.resolve = resolve; });
  handler = async () => { await gate.promise; return good('OK'); };
  before = calls.length;
  const first = ctx.testAiSettings(false);
  await ctx.testAiSettings(false);
  check(calls.length === before + 1, 'concurrent test clicks do not send duplicate calls');
  check(el('btn-save-ai-settings').disabled && el('cfg-ai-model').disabled, 'settings frozen during test');
  gate.resolve(); await first;
  el('btn-save-ai-settings').listeners.click();
  check(stored.get('wc_custom_ai_baseurl') === 'https://api.volink.org/v1', 'save normalizes base');
  check(stored.get('wc_custom_ai_apikey') === 'offline-demo-secret', 'appStorage policy retained');
  const savedBefore = [...stored];
  el('cfg-ai-baseurl').value = 'https://generativelanguage.googleapis.com/v1beta/models/demo:generateContent';
  el('btn-save-ai-settings').listeners.click();
  assert.deepEqual([...stored], savedBefore); assertions++;
  check(toasts.at(-1).includes('Google 原生') && !toasts.at(-1).includes('offline-demo-secret'), 'native URL blocked before saving');
  check(!('importAiCalendarToFeed' in ctx), 'test harness has no Calendar writer');
  console.log(`PASS: ${assertions} API helper/settings assertions; real-source request and settings handlers tested. No network or repo writes.`);
})().catch(error => { console.error(error); process.exitCode = 1; });

