#!/usr/bin/env node
'use strict';
// Run only AFTER image-fix.py has been applied. All service responses are offline fixtures.
// No actual AI keys are read; no Calendar/Firebase writer is available in this test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const harness = process.env.WHITECLUB_UI_HARNESS || path.resolve(root, '..', 'white-club-ui-tests');
const { JSDOM } = require(require.resolve('jsdom', { paths: [harness] }));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function between(first, last) {
  const a = html.indexOf(first), b = html.indexOf(last, a + first.length);
  assert.ok(a >= 0 && b > a, `Missing source boundary ${first}; apply image-fix.py first`);
  return html.slice(a, b);
}
const ai = between('    // ==================== VOLINK AI 智慧填表與海報辨識', '    // ==================== VOLINK AI 參數管理');
const preparation = between('    // BEGIN AI CALENDAR IMAGE PREPARATION', '    // END AI CALENDAR IMAGE PREPARATION');
const png = 'data:image/png;base64,' + Buffer.from('\x89PNG\r\n\x1a\nFAKE_OFFLINE_IMAGE', 'latin1').toString('base64');
const jpeg = 'data:image/jpeg;base64,' + Buffer.from('\xff\xd8\xffFAKE_OFFLINE_IMAGE', 'latin1').toString('base64');
const webp = 'data:image/webp;base64,' + Buffer.from('RIFF0000WEBPFAKE_OFFLINE_IMAGE').toString('base64');
const tests = [];
const test = (label, fn) => tests.push({ label, fn });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const liveContexts = new Set();
function setup() {
  const dom = new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''), { url: 'https://whiteclub-image.invalid/', runScripts: 'outside-only' });
  liveContexts.add(dom);
  const w = dom.window, state = { requests: [], readers: [], images: [], dimensions: [983,473], draws: [], encodes: [], encodedPNG: png, encodedJPEG: jpeg, response: { choices: [{ finish_reason: 'stop', message: { content: '[]' } }] } };
  w.FileReader = class {
    readAsDataURL(file) {
      state.readers.push(this);
      if (file.holdRead) return;
      this.result = file.dataUrl || png;
      w.setTimeout(() => this.onload?.({ target: this }), 0);
    }
    abort() { state.abortedRead = true; this.onabort?.(); }
  };
  w.Image = class {
    constructor() { this.naturalWidth = state.dimensions[0]; this.naturalHeight = state.dimensions[1]; state.images.push(this); }
    set src(value) { this._src = value; if (state.holdImage) return; w.setTimeout(() => state.failImage ? this.onerror?.() : this.onload?.(), 0); }
    get src() { return this._src; }
    decode() { return state.holdDecode ? new Promise(() => {}) : Promise.resolve(); }
    removeAttribute(name) { if (name === 'src') this._src = ''; }
  };
  const create = w.document.createElement.bind(w.document);
  w.document.createElement = function(name, ...args) {
    const element = create(name, ...args);
    if (name === 'canvas') {
      element.getContext = () => ({ drawImage: (...values) => state.draws.push(values.slice(1)), fillRect: () => {}, imageSmoothingEnabled: false, imageSmoothingQuality: '', globalCompositeOperation: '', fillStyle: '' });
      element.toDataURL = (mime, quality) => { state.encodes.push({ mime, quality, width: element.width, height: element.height }); return mime === 'image/jpeg' ? state.encodedJPEG : state.encodedPNG; };
    }
    return element;
  };
  Object.assign(w, {
    currentStartDate: new w.Date('2027-01-01T00:00:00'),
    EVENT_TYPES: [['Event','活動'],['Course','課程'],['Visit','參觀／Booking'],['Notice','通知'],['Misc','其他'],['Other','Titanic']].map(([key,label]) => ({key,label})),
    VENUES: [{ key: '2F', label: '2/F' }], DEFAULT_VENUE: '2F', FEED_MODE: true, FORMAL_FEED: true,
    cloudAuthGeneration: 1, cloudUser: {}, cloudSyncReady: true,
    appStorage: { getItem: key => ({ wc_custom_ai_apikey: 'OFFLINE_TEST_KEY', wc_custom_ai_baseurl: 'https://ai-image.invalid/v1', wc_custom_ai_model: 'offline-original-model' })[key] || null },
    safeCreateIcons: () => {}, beginBusy: () => 1, endBusy: () => {}, showToast: () => {}, getAllEvents: () => [],
    sendCalendarWrite: () => { throw Error('Calendar writes forbidden in image tests'); },
    fetchCalendarFeed: () => { throw Error('Unexpected production feed path'); },
    console: { ...console, error: () => { throw Error('Raw recognition errors must not be logged'); } },
    fetch: async (url, options) => {
      assert.equal(String(url), 'https://ai-image.invalid/v1/chat/completions');
      assert.equal(options.method, 'POST');
      state.requests.push({ url, body: JSON.parse(options.body), headers: options.headers });
      return { ok: true, status: 200, text: async () => JSON.stringify(state.response) };
    },
  });
  w.XMLHttpRequest = function() { throw Error('XHR forbidden'); };
  w.WebSocket = function() { throw Error('WebSocket forbidden'); };
  w.eval(ai + `
    refreshAiCalendarDuplicateStatuses = () => {}; renderAiCalendarResults = () => {}; readAiCalendarFeedSnapshot = async () => [];
    Object.defineProperty(window, 'aiCalendarImageDataUrl', { get: () => aiCalendarImageDataUrl, set: value => { aiCalendarImageDataUrl = value; } });
    Object.defineProperty(window, 'aiCalendarImageName', { get: () => aiCalendarImageName, set: value => { aiCalendarImageName = value; } });
    Object.defineProperty(window, 'aiCalendarRows', { get: () => aiCalendarRows, set: value => { aiCalendarRows = value; } });
    Object.defineProperty(window, 'aiCalendarReadPending', { get: () => aiCalendarReadPending, set: value => { aiCalendarReadPending = value; } });
    Object.defineProperty(window, 'aiCalendarPendingReview', { get: () => aiCalendarPendingReview, set: value => { aiCalendarPendingReview = value; } });
  `);
  const run = code => w.eval(code), get = id => w.document.getElementById(id);
  run('openAiCalendarImportModal()');
  const upload = async (extra = {}) => { w.__file = { name: 'schedule.png', type: 'image/png', size: 100, ...extra }; await run('handleAiCalendarImage(__file)'); };
  const close = () => { dom.window.close(); liveContexts.delete(dom); };
  const prepare = (width, height, data = png) => { w.__image = { naturalWidth: width, naturalHeight: height }; w.__data = data; return run('prepareAiCalendarImage(__image, __data)'); };
  return { w, run, get, state, upload, close, prepare };
}

test('PNG screenshot remains byte-for-byte lossless at 983×473, with actual dimensions visible', async () => {
  const h=setup(); await h.upload(); assert.equal(h.run('aiCalendarImageDataUrl'),png); assert.equal(h.state.encodes.length,0);
  assert.match(h.get('ai-calendar-image-details').textContent,/983 × 473/); assert.equal(h.get('ai-calendar-thumbnail').src,png);
  assert.equal(h.get('ai-calendar-file-name').textContent,'schedule.png'); assert.equal(h.state.requests.length,0); h.close();
});
test('Empty/generic MIME and misleading image MIME normalize from real file signature before decoding', async () => {
  for(const input of [{type:'',name:'calendar.PNG'}, {type:'application/octet-stream',name:'calendar.jpg',dataUrl:jpeg.replace('image/jpeg','application/octet-stream')}, {type:'',name:'calendar.webp',dataUrl:webp.replace('image/webp','')}, {type:'image/png',name:'calendar.png',dataUrl:jpeg}]) {
    const h=setup(); await h.upload(input); assert.match(h.run('aiCalendarImageDataUrl'),/^data:image\/(png|jpeg|webp);/); assert.equal(h.state.images.length,1); assert.equal(h.get('ai-calendar-error').textContent,''); h.close();
  }
});
test('HEIC/PDF have actionable conversion guidance, including real content behind a .png name', async () => {
  for(const input of [{name:'x.heic',type:''}, {name:'x.pdf',type:'application/octet-stream'}, {name:'x.png',dataUrl:'data:image/png;base64,'+Buffer.from('%PDF-1.7').toString('base64')}, {name:'x.png',dataUrl:'data:image/png;base64,'+Buffer.from('\0\0\0\x18ftypheic0000').toString('base64')}]) {
    const h=setup(); await h.upload(input); assert.match(h.get('ai-calendar-error').textContent,/PDF|HEIC/); assert.match(h.get('ai-calendar-error').textContent,/截圖|轉|匯出/); assert.equal(h.run('aiCalendarImageDataUrl'),''); assert.equal(h.state.requests.length,0); h.close();
  }
});
test('Original 15 MB accepted; over-limit, unsupported SVG, and corrupt bytes rejected without sending', async () => {
  const h=setup(); await h.upload({size:15*1024*1024}); assert.equal(h.run('aiCalendarImageDataUrl'),png); h.close();
  for(const input of [{size:15*1024*1024+1},{name:'x.svg',type:'image/svg+xml'},{dataUrl:'data:image/png;base64,VEhJU19JU19OT1RfQU5fSU1BR0U='}]) { const x=setup();await x.upload(input);assert.notEqual(x.get('ai-calendar-error').textContent,'');assert.equal(x.state.requests.length,0);x.close(); }
});
test('Whole large image scales only to 4096 long edge with aspect ratio, not to 1024', async () => {
  const h=setup(),p=h.prepare(8192,4096); assert.equal(p.width,4096);assert.equal(p.height,2048);assert.deepEqual(h.state.draws[0],[0,0,4096,2048]);assert.equal(h.state.encodes[0].mime,'image/png');h.close();
});
test('Payload encoding tries PNG first and then high-quality JPEG locally, without more resizing or service retries', async () => {
  const h=setup();h.state.encodedPNG='data:image/png;base64,'+'A'.repeat(6*1024*1024);
  const p=h.prepare(4096,2048,'data:image/png;base64,'+'A'.repeat(6*1024*1024));assert.equal(p.width,4096);assert.equal(p.height,2048);assert.ok(p.dataUrl.length<=5*1024*1024);
  assert.deepEqual(h.state.encodes.map(x=>x.mime),['image/png','image/jpeg']);assert.equal(h.state.encodes[1].quality,0.94);assert.equal(h.state.requests.length,0);h.close();
});
test('If all reasonable local encodings exceed 5 MB, fail clearly rather than blindly shrink text', async () => {
  const h=setup();h.state.encodedPNG='data:image/png;base64,'+'A'.repeat(6*1024*1024);h.state.encodedJPEG='data:image/jpeg;base64,'+'A'.repeat(6*1024*1024);
  assert.throws(()=>h.prepare(4096,2048,h.state.encodedPNG),/5 MB.*細字/);assert.deepEqual(h.state.encodes.slice(1).map(x=>x.quality),[0.94,0.90,0.86]);h.close();
});
test('Native decode failure clears pending state and resets recognition controls', async () => {
  const h=setup();h.state.failImage=true;await h.upload();assert.match(h.get('ai-calendar-error').textContent,/解碼/);assert.equal(h.run('aiCalendarReadPending'),false);assert.equal(h.get('btn-ai-calendar-analyze').disabled,false);assert.equal(h.run('aiCalendarImageDataUrl'),'');h.close();
});
test('File read timeout aborts and async decode timeout is bounded, even when decode() stalls', async () => {
  const h=setup();h.w.__file={holdRead:true};await assert.rejects(h.run('readAiCalendarImageFile(__file, 5)'),/停止等待/);assert.equal(h.state.abortedRead,true);
  h.state.holdDecode=true;h.w.__data=png;await assert.rejects(h.run('decodeAiCalendarImage(__data, 5)'),/停止等待/);h.close();
});
test('Closing during read invalidates stale completion and restores controls', async () => {
  const h=setup();h.w.__file={name:'old.png',type:'image/png',size:1,holdRead:true};const work=h.run('handleAiCalendarImage(__file)');assert.equal(h.get('btn-ai-calendar-analyze').disabled,true);
  h.run('closeAiCalendarImportModal()');const reader=h.state.readers[0];reader.result=png;reader.onload({target:reader});await work;
  assert.equal(h.run('aiCalendarImageDataUrl'),'');assert.equal(h.run('aiCalendarReadPending'),false);assert.equal(h.get('btn-ai-calendar-analyze').disabled,false);h.close();
});
test('New upload wins over older asynchronous read; old completion cannot clear or unlock newer state', async () => {
  const h=setup();h.w.__file={name:'old.png',type:'image/png',size:1,holdRead:true};const old=h.run('handleAiCalendarImage(__file)');await h.upload({name:'new.png'});
  const reader=h.state.readers[0];reader.result=jpeg;reader.onload({target:reader});await old;assert.equal(h.run('aiCalendarImageName'),'new.png');assert.equal(h.run('aiCalendarImageDataUrl'),png);h.close();
});
test('Reset during decode prevents late decode from restoring a closed screenshot', async () => {
  const h=setup();h.state.holdImage=true;h.w.__file={name:'old.png',type:'image/png',size:1};const work=h.run('handleAiCalendarImage(__file)');await tick();await tick();assert.equal(h.state.images.length,1);
  h.run('closeAiCalendarImportModal()');h.state.images[0].onload();await work;assert.equal(h.run('aiCalendarImageDataUrl'),'');assert.equal(h.get('btn-ai-calendar-analyze').disabled,false);h.close();
});
test('Review modal and uncertain Calendar result both block replacement and new recognition', async () => {
  const h=setup();h.run('aiCalendarPendingReview = { offline:true };');await h.upload();assert.equal(h.state.readers.length,0);await h.run('startAiCalendarRecognition()');assert.equal(h.state.requests.length,0);
  h.run('aiCalendarPendingReview=null;aiCalendarRows=[{_importUncertain:true}];');await h.upload();assert.match(h.get('ai-calendar-error').textContent,/未確認/);assert.equal(h.state.readers.length,0);h.close();
});
test('Parser accepts complete array, fenced JSON, textual content parts and the known events envelope', () => {
  const h=setup();for(const input of ['[{"title":"Name [A] with \\"quotes\\""}]','```json\n[{"title":"活動"}]\n```','{"events":[{"title":"活動"}]}',[{type:'text',text:'[{"title":"活動"}]'}]]) {
    h.w.__content=input;assert.equal(h.run('extractAiJsonArray(__content)').length,1);
  }h.close();
});
test('Parser rejects malformed JSON, arbitrary envelopes, prose and partial recovery without leaking raw content', () => {
  const h=setup();for(const input of ['{"data":[{"title":"secret raw"}]}','{"events":[],"unknown":true}','Here are events [{"title":"secret raw"}]','[{"title":"secret raw",}]','[null]','{"events":[{"title":"secret raw"}],"truncated":','[{"title":"secret raw"}', 'OFFLINE_TEST_KEY']) {
    h.w.__content=input;assert.throws(()=>h.run('extractAiJsonArray(__content)'),error=>!/secret raw|OFFLINE_TEST_KEY|Unexpected token/.test(error.message)&&/JSON|文字/.test(error.message));
  }h.close();
});
test('Recognition uses exact configured model and endpoint, high detail and 8192 tokens, no Calendar writes or retry', async () => {
  const h=setup();await h.upload();h.state.response={choices:[{finish_reason:'stop',message:{content:JSON.stringify([{title:'獨立場次',date:'2027-01-06',startTime:'15:00',endTime:''},{title:'獨立場次',date:'2027-01-06',startTime:'19:00',endTime:''}])}}]};await h.run('startAiCalendarRecognition()');
  assert.equal(h.state.requests.length,1);const body=h.state.requests[0].body;assert.equal(body.model,'offline-original-model');assert.equal(body.max_tokens,8192);assert.equal(body.messages[0].content[1].image_url.detail,'high');assert.equal(body.messages[0].content[1].image_url.url,png);
  assert.match(body.messages[0].content[0].text,/3pm & 7pm/);assert.match(body.messages[0].content[0].text,/獨立場次/);assert.match(body.messages[0].content[0].text,/7:30-10pm/);
  const rows=h.run('aiCalendarRows');assert.equal(rows.length,2);assert.equal(rows[0].startTime,'15:00');assert.equal(rows[1].startTime,'19:00');assert.equal(rows[0].endTime,'16:30');assert.equal(rows[0].inferredEndTime,true);h.close();
});
test('Empty/no-data/truncated/invalid responses have distinct friendly explanations; one request only', async () => {
  for(const fixture of [{content:'[]',match:/沒有讀到/},{content:'',match:/沒有回傳/},{content:'[{"title":"secret raw"}',match:/完整結束/},{content:'[{"title":"secret raw",}]',match:/有效/},{content:'[]',finish:'length',match:/截斷/},{content:'[]',finish:'content_filter',match:/拒絕/}]) {
    const h=setup();await h.upload();h.state.response={choices:[{finish_reason:fixture.finish||'stop',message:{content:fixture.content}}]};await h.run('startAiCalendarRecognition()');assert.match(h.get('ai-calendar-error').textContent,fixture.match);assert.doesNotMatch(h.get('ai-calendar-error').textContent,/secret raw|Unexpected token|OFFLINE_TEST_KEY/);assert.equal(h.state.requests.length,1);assert.equal(h.run('aiCalendarRows.length'),0);assert.equal(h.get('btn-ai-calendar-analyze').disabled,false);h.close();
  }
});

async function realBrowserTests() {
  const { chromium } = require(require.resolve('playwright', { paths: [harness] }));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();const unexpected=[];const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{ unexpected.push(route.request().url());return route.abort(); });
    await page.setContent('<div id="preview" class="hidden"><img id="thumbnail"><div><p id="name"></p></div></div><button id="analyze"></button><span id="analyze-text"></span><p id="error"></p>');
    await page.addScriptTag({content:`
      let aiCalendarImporting=false,aiCalendarRecognizing=false,aiCalendarPendingReview=null,aiCalendarRows=[],aiCalendarFreshEvents=null,aiCalendarCheckFailed=false,aiCalendarReadPending=false,aiCalendarImageVersion=0,aiCalendarImageDataUrl='',aiCalendarImageName='';
      const aiCalendarAnalyzeBtn=document.getElementById('analyze'),aiCalendarAnalyzeText=document.getElementById('analyze-text'),aiCalendarPreview=document.getElementById('preview'),aiCalendarThumbnail=document.getElementById('thumbnail'),aiCalendarFileName=document.getElementById('name'),aiCalendarResults=null,aiCalendarResultList=null,aiCalendarConfirmBtn=null;
      const setAiCalendarError=message=>document.getElementById('error').textContent=message;
      ${preparation}
    `});
    const records=await page.evaluate(async()=>{
      const records=[];
      function fixture(width,height) {
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,width,height);context.fillStyle='black';context.font='20px sans-serif';
        for(let y=50;y<height-30;y+=40)context.fillText('2027-01 Schedule 15:00 & 19:00',50,y);
        context.fillStyle='red';context.fillRect(0,0,25,25);context.fillStyle='blue';context.fillRect(width-25,height-25,25,25);return canvas;
      }
      for(const mime of ['image/png','image/jpeg','image/webp']) {
        const source=fixture(983,473),dataUrl=source.toDataURL(mime,0.95),blob=await(await fetch(dataUrl)).blob();
        await handleAiCalendarImage(new File([blob],mime==='image/png'?'calendar.png':'calendar.'+(mime==='image/jpeg'?'jpg':'webp'),{type:mime==='image/png'?'':'application/octet-stream'}));
        if(document.getElementById('error').textContent)throw Error(document.getElementById('error').textContent);
        const image=await decodeAiCalendarImage(aiCalendarImageDataUrl);if(image.naturalWidth!==983||image.naturalHeight!==473)throw Error('Small image resized');
        if(mime==='image/png'&&aiCalendarImageDataUrl!==dataUrl)throw Error('Small lossless PNG changed');
        if(!document.getElementById('ai-calendar-image-details').textContent.includes('983 × 473'))throw Error('Dimensions missing');
        records.push({mime,width:image.naturalWidth,height:image.naturalHeight,payload:aiCalendarImageDataUrl.length});
      }
      const source=fixture(8192,4096),original=source.toDataURL('image/png');const decoded=await decodeAiCalendarImage(original);const prepared=prepareAiCalendarImage(decoded,original);
      if(prepared.width!==4096||prepared.height!==2048||prepared.dataUrl.length>5*1024*1024)throw Error('Conservative large-image preparation failed');
      const scaled=await decodeAiCalendarImage(prepared.dataUrl),check=document.createElement('canvas');check.width=scaled.naturalWidth;check.height=scaled.naturalHeight;const context=check.getContext('2d');context.drawImage(scaled,0,0);
      const first=[...context.getImageData(2,2,1,1).data],last=[...context.getImageData(check.width-3,check.height-3,1,1).data];
      if(first[0]<240||first[2]>20||last[2]<240||last[0]>20)throw Error('Whole image edge content lost');records.push({mime:'large PNG',width:prepared.width,height:prepared.height,first,last});
      try { await decodeAiCalendarImage('data:image/png;base64,iVBORw0KGgoAAAAB',1000);throw Error('Corrupt real PNG accepted'); } catch(error) { if(!/解碼/.test(error.message))throw error; }
      // Actual supplied PNG, when present, is read locally only; no OCR or external request.
      return records;
    });
    const sample=path.resolve('/home/ubuntu/upload/pasted_file_GnZHsb_image.png');
    if(fs.existsSync(sample)) {
      const data='data:image/png;base64,'+fs.readFileSync(sample).toString('base64');
      const record=await page.evaluate(async data=>{const image=await decodeAiCalendarImage(data),p=prepareAiCalendarImage(image,data);return {width:p.width,height:p.height,lossless:p.dataUrl===data,payload:p.dataUrl.length};},data);
      assert.equal(record.width,983);assert.equal(record.height,473);assert.equal(record.lossless,true);records.push({mime:'supplied PNG (local decode only)',...record});
    }
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
    console.log(`PASS real Chromium: ${JSON.stringify(records)}; zero external requests`);
  } finally { await browser.close(); }
}
(async()=>{
  let passed=0;
  for(const {label,fn} of tests) {try{await fn();passed++;console.log(`PASS ${label}`);}finally{for(const dom of liveContexts)dom.window.close();liveContexts.clear();}}
  if(!process.argv.includes('--unit-only'))await realBrowserTests();
  console.log(`PASS ${passed} image-reading groups${process.argv.includes('--unit-only')?' (browser skipped)':' plus real Chromium'}; no actual AI/Calendar/Firebase service requests.`);
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
