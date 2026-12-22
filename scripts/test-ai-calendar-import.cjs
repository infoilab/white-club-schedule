#!/usr/bin/env node
'use strict';
// Offline DOM tests: real AI handler + real sendCalendarWrite; all HTTP mocked on .invalid origins.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const harness = process.env.WHITECLUB_UI_HARNESS || path.resolve(root, '..', 'white-club-ui-tests');
const { JSDOM } = require(require.resolve('jsdom', { paths: [harness] }));
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const between = (first, last) => { const a=html.indexOf(first), b=html.indexOf(last,a+first.length); assert.ok(a>=0 && b>a, first); return html.slice(a,b); };
const ai = between('    // ==================== VOLINK AI 智慧填表與海報辨識', '    // ==================== VOLINK AI 參數管理');
const writer = between('    async function sendCalendarWrite(', '    /**\n     * 新增／編輯活動');
const auth = between('    function approvedCloudUser(', '    function formalContext(');
const publicFeed = between('    function publicFeedPayload(', '    function getTypeStyle(');
const normalizeFeed = between('    function normalizeFeedEvents(', '    function applyFeedPayload(');
const settings = between('    // ==================== VOLINK AI 參數管理', "    document.getElementById('select-model-preset')");
const clone = x => JSON.parse(JSON.stringify(x));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
// Signature-valid dummy fixture; pixel decoding is deliberately mocked offline.
const OFFLINE_IMAGE = 'data:image/png;base64,' + Buffer.from('\x89PNG\r\n\x1a\nOFFLINE', 'latin1').toString('base64');
const tests=[];
const test=(label,fn)=>tests.push({label,fn});
function setup() {
  const dom = new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''), { url:'https://whiteclub-ai.invalid/', runScripts:'outside-only' });
  const w=dom.window, requests=[], writes=[], toasts=[], state={ feed:[], ai:[], refreshes:0, tokenReads:0 };
  state.storage=new Map(Object.entries({wc_custom_ai_apikey:'OFFLINE_KEY',wc_custom_ai_baseurl:'https://ai-provider.invalid/v1',wc_custom_ai_model:'offline-vision'}));
  Object.assign(w, {
    OFFLINE_IMAGE,
    FileReader:class {
      readAsDataURL() { w.setTimeout(()=>{this.result=OFFLINE_IMAGE;this.onload?.();},0); }
      abort() { this.onabort?.(); }
    },
    Image:class {
      constructor() { this.naturalWidth=1080;this.naturalHeight=1350; }
      set src(value) { this._src=value;w.setTimeout(()=>this.onload?.(),0); }
      get src() { return this._src; }
      async decode() { await tick();state.imageDecodes=(state.imageDecodes||0)+1;if(state.imageDecodeHook)await state.imageDecodeHook(); }
      removeAttribute(name) { if(name==='src')this._src=''; }
    },
    FEED_MODE:true, FORMAL_FEED:true, ILAB_TEST_MODE:false, cloudSyncReady:true, cloudAuthGeneration:1, cloudAuthRejected:false,
    FIREBASE_OWNER_EMAIL:'community@whiteclub.co', ACTIVE_FEED_URL:'https://calendar-bridge.invalid/exec',
    cloudUser:{ email:'community@whiteclub.co',emailVerified:true,getIdToken:async()=>{state.tokenReads++; return 'OFFLINE_TOKEN';} },
    feedBridgeCapabilities:{}, currentStartDate:new w.Date('2026-12-13T00:00:00'),
    EVENT_TYPES:[['Event','活動'],['Course','課程'],['Visit','參觀／Booking'],['Notice','通知'],['Misc','其他'],['Other','Titanic']].map(([key,label])=>({key,label})),
    VENUES:[['1S','1/F 細房'],['1B','1/F 大房'],['2F','2/F']].map(([key,label])=>({key,label})),DEFAULT_VENUE:'2F',
    getAllEvents:()=>clone(state.feed), safeCreateIcons:()=>{},beginBusy:()=>1,endBusy:()=>{},renderCurrentView:()=>{},
    persistAllData:()=>{throw new Error('Formal AI must never persist local events/roster');},
    pushEventToGoogleCalendar:()=>{throw new Error('Formal AI must never use legacy Calendar token');},
    fetchCalendarFeed:async()=>{state.refreshes++;},
    showToast:message=>toasts.push(message),formalObject:value=>value&&typeof value==='object'&&!Array.isArray(value),
    addDaysYMD:(day,delta)=>{const d=new Date(`${day}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);},
    appStorage:{getItem:key=>state.storage.get(key)||null,setItem:(key,value)=>state.storage.set(key,String(value))},
    eventsData:[],googleAccessToken:null,
    console:{...console,error:()=>{}},
  });
  w.fetch=async(url,options={})=>{
    requests.push({url:String(url),options});
    assert.ok(String(url).includes('.invalid/'), 'No live network allowed');
    if(String(url).includes('ai-provider')) {
      if(state.aiHook) return state.aiHook(options);
      return {ok:true,status:200,text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify(state.ai)}}]})};
    }
    if(options.method==='POST') {
      const payload=JSON.parse(options.body); writes.push(payload);
      if(state.writeHook) return state.writeHook(payload,writes.length);
      const event={id:payload.action==='update'?payload.id:`offline-${writes.length}`,title:payload.title,type:payload.type,venues:payload.venues,...(payload.action==='update'?{date:payload.date,startTime:payload.startTime,endTime:payload.endTime}:payload.sessions[0])};
      if(payload.action==='update')state.feed=state.feed.filter(item=>item.id!==payload.id);
      state.feed.push(event);return {ok:true,json:async()=>({ok:true,event})};
    }
    if(state.readHook) return state.readHook();
    return {ok:true,json:async()=>({ok:true,events:clone(state.feed)})};
  };
  w.XMLHttpRequest=()=>{throw new Error('XHR forbidden');}; w.WebSocket=()=>{throw new Error('WebSocket forbidden');};
  w.eval(auth+publicFeed+normalizeFeed+writer+ai+settings + `
    Object.defineProperty(window, 'aiCalendarRows', { get: () => aiCalendarRows, set: value => { aiCalendarRows = value; } });
    Object.defineProperty(window, 'aiCalendarImageDataUrl', { get: () => aiCalendarImageDataUrl, set: value => { aiCalendarImageDataUrl = value; } });
    Object.defineProperty(window, 'aiCalendarImageName', { get: () => aiCalendarImageName, set: value => { aiCalendarImageName = value; } });
    Object.defineProperty(window, 'aiCalendarFreshEvents', { get: () => aiCalendarFreshEvents });
    Object.defineProperty(window, 'aiCalendarReadPending', { get: () => aiCalendarReadPending, set: value => { aiCalendarReadPending = value; } });
    Object.defineProperty(window, 'aiCalendarImageVersion', { get: () => aiCalendarImageVersion, set: value => { aiCalendarImageVersion = value; } });
  `);
  const run=code=>w.eval(code), get=id=>w.document.getElementById(id);
  get('btn-open-ai-calendar-import').click();
  const seed=rows=>{w.__rows=rows;run('aiCalendarRows = __rows; renderAiCalendarResults();');};
  const row=(title='Workshop',extra={})=>({title,date:'2026-12-15',startTime:'19:00',endTime:'20:30',type:'Event',venues:['2F'],include:true,confidence:'high',notes:'',...extra});
  const submit=async()=>{get('btn-confirm-ai-calendar-import').click();for(let i=0;i<8;i++) await tick();};
  const result=()=>clone(run('aiCalendarRows'));
  const waitForImage=async()=>{for(let i=0;i<8&&w.aiCalendarReadPending;i++)await tick();assert.equal(w.aiCalendarReadPending,false,'Image read/decode must settle promptly');};
  return {dom,w,run,get,seed,row,submit,result,waitForImage,state,requests,writes,toasts,close:()=>dom.window.close()};
}
test('Visible top-right entry is allowed on Feed calendars, excluded from roster; six types and explicit rooms',async()=>{
 const h=setup();assert.match(html,/aiCalendarBtn\.classList\.toggle\('hidden', !isCalendarView\)/);
 assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));
 assert.equal(h.get('ai-calendar-target-type').options.length,7);assert.equal(h.get('ai-calendar-target-floor').options.length,3);
 assert.ok(h.get('ai-calendar-dropzone').contains(h.get('ai-calendar-file-input'))===false);h.close();
});
test('Header AI Key beside close and inline settings both open the same topmost settings without losing image or edited draft',async()=>{
 const h=setup();assert.equal(h.get('btn-ai-calendar-header-key').parentElement,h.get('btn-close-ai-calendar-import').parentElement);
 assert.equal(h.get('btn-ai-calendar-header-key').textContent.trim(),'AI Key');
 await h.run("handleAiCalendarImage({name:'schedule.png',type:'image/png',size:1})");assert.equal(h.state.imageDecodes,1);h.get('ai-calendar-target-month').value='2027-01';
 h.seed([h.row('已修改活動',{include:false,venues:['1S','2F']})]);const before=h.result();
 for(const [trigger,exit] of [['btn-ai-calendar-header-key','btn-close-ai-settings'],['btn-ai-calendar-settings','btn-cancel-ai-settings'],['btn-ai-calendar-header-key','Escape']]){
  h.get(trigger).click();assert.ok(!h.get('modal-ai-settings').classList.contains('hidden'));assert.equal(h.get('modal-ai-settings').style.zIndex,'150');
  assert.equal(h.get('cfg-ai-apikey').value,'OFFLINE_KEY');assert.equal(h.get('cfg-ai-model').value,'offline-vision');
  if(exit==='Escape')h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));else h.get(exit).click();
  assert.ok(h.get('modal-ai-settings').classList.contains('hidden'));assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));
  assert.equal(h.run('aiCalendarImageDataUrl'),OFFLINE_IMAGE);assert.equal(h.get('ai-calendar-file-name').textContent,'schedule.png');
  assert.ok(!h.get('ai-calendar-image-preview').classList.contains('hidden'));assert.equal(h.get('ai-calendar-target-month').value,'2027-01');assert.deepEqual(h.result(),before);
 }
 assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);h.close();
});
test('Header AI Key saves through existing browser settings and both entry points reload it without any network call',async()=>{
 const h=setup();h.seed([h.row('保留草稿')]);const before=h.result();h.get('btn-ai-calendar-header-key').click();assert.equal(h.get('cfg-ai-apikey').type,'password');
 h.get('cfg-ai-apikey').value=' OFFLINE_NEW_KEY ';h.get('cfg-ai-baseurl').value=' https://ai-provider.invalid/v2 ';h.get('cfg-ai-model').value=' offline-new-vision ';h.get('btn-save-ai-settings').click();
 assert.ok(h.get('modal-ai-settings').classList.contains('hidden'));assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));assert.deepEqual(h.result(),before);
 assert.equal(h.state.storage.get('wc_custom_ai_apikey'),'OFFLINE_NEW_KEY');assert.match(h.get('ai-calendar-setup-status').textContent,/AI API 已設定/);
 h.get('btn-ai-calendar-settings').click();assert.equal(h.get('cfg-ai-apikey').value,'OFFLINE_NEW_KEY');assert.equal(h.get('cfg-ai-baseurl').value,'https://ai-provider.invalid/v2');assert.equal(h.get('cfg-ai-model').value,'offline-new-vision');
 assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);h.close();
});
test('Full dates retain year/month; day-only defaults, leap dates and clock parsing remain valid',async()=>{
 const h=setup();const r=(v,m)=>{h.w.__v=v;h.w.__m=m;return h.run('normalizeAiCalendarDate(__v,__m)');};
 assert.equal(r('2027-01-05','2026-12'),'2027-01-05');assert.equal(r('2027年1月5日','2026-12'),'2027-01-05');
 assert.equal(r('15','2026-12'),'2026-12-15');assert.equal(r('2/3','2027-12'),'2027-02-03');assert.equal(r('2026-02-29','2026-12'),'');
 assert.equal(r('星期五','2026-12'),'');assert.equal(r('29','2028-02'),'2028-02-29');
 assert.equal(h.run("parseAiCalendarTime('下午7:30')"),'19:30');assert.equal(h.run("parseAiCalendarTime('25:00')"),'');h.close();
});
test('AI recognition sends image to configured provider only, produces editable draft, never creates Calendar automatically',async()=>{
 const h=setup();h.state.ai=[{title:'單張海報',date:'2027-01-05',startTime:'19:00',endTime:'',type:'Course',venues:['1B'],confidence:'low',notes:'名稱請核對'}];
 h.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');await h.run('startAiCalendarRecognition()');
 assert.equal(h.writes.length,0);assert.equal(h.requests.length,2);assert.match(h.requests[1].url,/calendar-bridge/);assert.equal(h.requests[1].options.cache,'no-store');
 const body=JSON.parse(h.requests[0].options.body);assert.equal(body.model,'offline-vision');assert.equal(body.messages[0].content[1].type,'image_url');
 const rows=h.result();assert.equal(rows[0].date,'2027-01-05');assert.equal(rows[0].endTime,'20:30');assert.equal(rows[0].inferredEndTime,true);assert.deepEqual(rows[0].venues,['1B']);
 assert.match(h.get('ai-calendar-result-list').textContent,/名稱請核對/);assert.match(h.get('ai-calendar-result-list').textContent,/信心較低/);
 const input=h.get('ai-calendar-result-list').querySelector('.ai-calendar-title');input.value='修訂課名';input.dispatchEvent(new h.w.Event('input'));assert.equal(h.result()[0].title,'修訂課名');h.close();
});
test('Actual confirmation calls existing authenticated create route, one session per activity, no local/legacy writes',async()=>{
 const h=setup();h.seed([h.row('活動甲'),h.row('活動乙',{date:'2026-12-16',type:'Visit',venues:['1S','1B']})]);await h.submit();
 assert.equal(h.writes.length,2);assert.equal(h.state.tokenReads,2);assert.equal(h.state.refreshes,1);
 assert.deepEqual(h.writes[1],{action:'create',title:'活動乙',type:'Visit',venues:['1S','1B'],allDay:false,sessions:[{title:'',date:'2026-12-16',startTime:'19:00',endTime:'20:30'}],idToken:'OFFLINE_TOKEN'});
 assert.equal(h.requests[0].options.cache,'no-store');assert.match(h.requests[0].url,/refresh=1/);assert.equal(h.requests[1].options.headers,undefined);
 assert.deepEqual(h.result(),[]);await h.submit();assert.equal(h.writes.length,2);h.close();
});
test('Completed import resets image, rows, defaults and errors but retains AI settings and Calendar events',async()=>{
 const h=setup(),storage=[...h.state.storage];
 await h.run("handleAiCalendarImage({name:'schedule.png',type:'image/png',size:1})");h.get('ai-calendar-target-month').value='2027-01';h.get('ai-calendar-target-floor').value='1S';h.get('ai-calendar-target-type').value='Course';
 h.seed([h.row('成功甲'),h.row('成功乙',{date:'2026-12-16'}),h.row('不選取',{include:false})]);await h.submit();
 assert.equal(h.writes.length,2);assert.equal(h.state.feed.length,2);assert.deepEqual(h.result(),[]);assert.equal(h.run('aiCalendarImageDataUrl'),'');assert.equal(h.run('aiCalendarImageName'),'');assert.equal(h.run('aiCalendarFreshEvents'),null);
 assert.equal(h.get('ai-calendar-thumbnail').getAttribute('src'),null);assert.equal(h.get('ai-calendar-file-name').textContent,'');assert.equal(h.get('ai-calendar-result-list').children.length,0);assert.equal(h.get('ai-calendar-result-count').textContent,'0');
 assert.ok(h.get('ai-calendar-image-preview').classList.contains('hidden'));assert.ok(h.get('ai-calendar-results').classList.contains('hidden'));assert.ok(h.get('ai-calendar-error').classList.contains('hidden'));assert.equal(h.get('btn-confirm-ai-calendar-import').disabled,true);
 assert.equal(h.get('ai-calendar-target-month').value,'2026-12');assert.equal(h.get('ai-calendar-target-floor').value,'2F');assert.equal(h.get('ai-calendar-target-type').value,'Auto');assert.deepEqual([...h.state.storage],storage);
 h.get('btn-ai-calendar-header-key').click();assert.equal(h.get('cfg-ai-apikey').value,'OFFLINE_KEY');h.get('btn-close-ai-settings').click();assert.deepEqual(h.result(),[]);h.close();
});
test('Closing screenshot modal clears its draft and stale completed rows; reopening keeps API ready',async()=>{
 for(const exit of ['btn-close-ai-calendar-import','btn-cancel-ai-calendar-import','Escape']){
  const h=setup();h.run("aiCalendarImageDataUrl=OFFLINE_IMAGE;aiCalendarImageName='old.png';");h.seed([h.row('舊結果',{_importSaved:true,include:false})]);h.get('ai-calendar-target-month').value='2027-01';
  if(exit==='Escape')h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));else h.get(exit).click();
  assert.ok(h.get('modal-ai-calendar-import').classList.contains('hidden'));h.get('btn-open-ai-calendar-import').click();assert.deepEqual(h.result(),[]);assert.equal(h.run('aiCalendarImageDataUrl'),'');assert.equal(h.get('ai-calendar-target-month').value,'2026-12');
  assert.match(h.get('ai-calendar-setup-status').textContent,/AI API 已設定/);assert.equal(h.state.storage.get('wc_custom_ai_apikey'),'OFFLINE_KEY');assert.equal(h.writes.length,0);h.close();
 }
});
test('All selected rows found in fresh Feed reset without creating or deleting any Calendar event',async()=>{
 const h=setup();h.seed([h.row('已存在')]);h.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');h.state.feed=[{id:'existing',title:'已存在',date:'2026-12-15',startTime:'19:00',endTime:'20:30'}];const before=clone(h.state.feed);await h.submit();
 assert.equal(h.writes.length,0);assert.deepEqual(h.state.feed,before);assert.deepEqual(h.result(),[]);assert.equal(h.run('aiCalendarImageDataUrl'),'');assert.equal(h.state.storage.get('wc_custom_ai_apikey'),'OFFLINE_KEY');h.close();
});
test('Partial or uncertain import stays intact across close; post-write refresh error does not auto-reset',async()=>{
 const h=setup();h.seed([h.row('成功'),h.row('未確認'),h.row('未提交')]);h.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');h.state.writeHook=(payload,n)=>{if(n===2)throw Error('offline interrupted');return {ok:true,json:async()=>({ok:true,event:{id:'saved'}})};};await h.submit();
 const before=h.result();assert.equal(before[0]._importSaved,true);assert.equal(before[1]._importUncertain,true);h.get('btn-close-ai-calendar-import').click();h.get('btn-open-ai-calendar-import').click();assert.deepEqual(h.result(),before);assert.equal(h.run('aiCalendarImageDataUrl'),OFFLINE_IMAGE);assert.equal(h.writes.length,2);h.close();
 const b=setup();b.seed([b.row('已寫入但未刷新')]);b.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');b.w.fetchCalendarFeed=async()=>{throw Error('offline refresh');};await b.submit();assert.equal(b.writes.length,1);assert.equal(b.result()[0]._importSaved,true);assert.equal(b.run('aiCalendarImageDataUrl'),OFFLINE_IMAGE);assert.match(b.get('ai-calendar-error').textContent,/畫面更新未完成/);b.close();
});
test('Unauthenticated, wrong-account and roster-not-ready confirmations fail closed with draft retained',async()=>{
 for(const mode of ['loggedout','wrong','notready']) {const h=setup();h.seed([h.row()]);if(mode==='loggedout')h.w.cloudUser=null;else if(mode==='wrong')h.w.cloudUser.email='wrong@example.invalid';else h.w.cloudSyncReady=false;
 await h.submit();assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);assert.equal(h.result()[0].title,'Workshop');assert.match(h.get('ai-calendar-error').textContent,/登入與同步/);h.close();}
});
test('Invalid date, malformed clock, midnight wrap, missing room and unknown type never submit',async()=>{
 for(const bad of [{date:'2026-02-30'},{startTime:'29:00'},{startTime:'23:30',endTime:'01:00'},{venues:[]},{type:'invalid'}]) {const h=setup();h.seed([h.row('活動',bad)]);await h.submit();assert.equal(h.writes.length,0);h.close();}
});
test('Fresh snapshot detects new duplicates even when display cache was empty, and batch duplicates cannot re-submit',async()=>{
 const h=setup();h.seed([h.row('唯一活動')]);h.state.feed=[{id:'outside-client',title:'唯一活動',date:'2026-12-15',startTime:'19:00',endTime:'20:30'}];await h.submit();assert.equal(h.writes.length,0);h.close();
 const b=setup();b.seed([b.row('同一活動'),b.row('同一活動')]);await b.submit();assert.equal(b.writes.length,1);b.close();
});
test('Fresh-read error stops all creates and retains selected rows',async()=>{
 const h=setup();h.state.readHook=()=>{throw new Error('offline read failure');};h.seed([h.row()]);await h.submit();assert.equal(h.writes.length,0);assert.equal(h.result()[0].include,true);assert.match(h.get('ai-calendar-error').textContent,/未提交任何/);h.close();
});
test('Partial write result preserves success and locks uncertain row, stops later rows, never silently retries',async()=>{
 const h=setup();h.seed([h.row('活動甲'),h.row('活動乙'),h.row('活動丙')]);h.state.writeHook=(payload,n)=>{if(n===2)throw new Error('connection lost');return {ok:true,json:async()=>({ok:true,event:{id:'success'}})};};await h.submit();
 assert.equal(h.writes.length,2);assert.equal(h.result()[0]._importSaved,true);assert.equal(h.result()[1]._importUncertain,true);assert.equal(h.result()[2].include,true);
 assert.match(h.get('ai-calendar-error').textContent,/已成功 1 項/);assert.ok(!h.get('ai-calendar-result-list').querySelector('[data-ai-calendar-row="1"] .ai-calendar-retry').classList.contains('hidden'));
 h.state.writeHook=null;await h.submit();assert.equal(h.writes.length,3);assert.equal(h.writes[2].title,'活動丙');assert.equal(h.result()[1]._importUncertain,true);h.close();
});
test('Auth change while ID token resolves sends no Calendar POST and preserves uncertain result',async()=>{
 const h=setup();h.seed([h.row()]);h.w.cloudUser.getIdToken=async()=>{h.w.cloudAuthGeneration++;return 'OFFLINE_TOKEN';};await h.submit();assert.equal(h.writes.length,0);assert.equal(h.result()[0]._importUncertain,true);h.close();
});
test('AI busy locks close, image replacement and confirmation; cancellation before file read ignores stale result',async()=>{
 const h=setup();let resolve;h.state.aiHook=()=>new Promise(r=>{resolve=r;});h.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');const promise=h.run('startAiCalendarRecognition()');await tick();
 assert.equal(h.get('btn-close-ai-calendar-import').disabled,true);h.run('closeAiCalendarImportModal()');assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));assert.equal(h.get('btn-confirm-ai-calendar-import').disabled,true);
 assert.equal(h.get('btn-ai-calendar-header-key').disabled,true);h.get('btn-ai-calendar-header-key').click();assert.ok(h.get('modal-ai-settings').classList.contains('hidden'));
 resolve({ok:true,status:200,text:async()=>JSON.stringify({choices:[{message:{content:'[]'}}]})});await promise;assert.equal(h.get('btn-close-ai-calendar-import').disabled,false);assert.equal(h.get('btn-ai-calendar-header-key').disabled,false);h.close();
 const b=setup();let reader;b.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};
 const read=b.run("handleAiCalendarImage({name:'a.png',type:'image/png',size:1})");assert.equal(b.w.aiCalendarReadPending,true);const version=b.w.aiCalendarImageVersion;
 b.run('closeAiCalendarImportModal()');assert.ok(b.w.aiCalendarImageVersion>version);assert.equal(b.w.aiCalendarReadPending,false);
 reader.result=OFFLINE_IMAGE;reader.onload();await read;assert.equal(b.run('aiCalendarImageDataUrl'),'');assert.equal(b.run('aiCalendarImageName'),'');assert.equal(b.state.imageDecodes||0,0);
 assert.equal(b.get('ai-calendar-thumbnail').getAttribute('src'),null);assert.ok(b.get('ai-calendar-image-preview').classList.contains('hidden'));assert.ok(b.get('modal-ai-calendar-import').classList.contains('hidden'));b.close();
});
test('Upload/paste accept valid image only; clipboard text ignored; oversized or unsupported image rejected',async()=>{
 const h=setup();await h.run("handleAiCalendarImage({name:'a.svg',type:'image/svg+xml',size:1})");assert.match(h.get('ai-calendar-error').textContent,/PNG/);
 await h.run("handleAiCalendarImage({name:'a.png',type:'image/png',size:16000000})");assert.match(h.get('ai-calendar-error').textContent,/15 MB/);
 let reader;h.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};
 const textPaste=new h.w.Event('paste',{cancelable:true});Object.defineProperty(textPaste,'clipboardData',{value:{items:[{type:'text/plain',getAsFile:()=>{throw Error('Clipboard text is not an image');}}]}});h.w.dispatchEvent(textPaste);assert.equal(textPaste.defaultPrevented,false);assert.equal(reader,undefined);
 const paste=new h.w.Event('paste',{cancelable:true});Object.defineProperty(paste,'clipboardData',{value:{items:[{type:'image/png',getAsFile:()=>({name:'clip.png',type:'image/png',size:1})}]}});h.w.dispatchEvent(paste);assert.equal(paste.defaultPrevented,true);
 reader.result=OFFLINE_IMAGE;reader.onload();await h.waitForImage();assert.equal(h.state.imageDecodes,1);assert.equal(h.get('ai-calendar-file-name').textContent,'clip.png');assert.equal(h.get('ai-calendar-thumbnail').getAttribute('src'),OFFLINE_IMAGE);h.close();
});
test('Unknown create cannot be discarded by replacing an image',async()=>{
 const h=setup();h.seed([h.row('未知寫入',{_importUncertain:true,include:false})]);await h.run("handleAiCalendarImage({name:'again.png',type:'image/png',size:1})");
 assert.equal(h.result()[0]._importUncertain,true);assert.match(h.get('ai-calendar-error').textContent,/不可換圖/);assert.equal(h.run('aiCalendarImageDataUrl'),'');h.close();
});
test('A successful empty fresh snapshot supersedes deleted stale cached duplicates',async()=>{
 const h=setup();h.state.feed=[{id:'deleted',title:'已刪活動',date:'2026-12-15',startTime:'19:00',endTime:'20:30'}];h.seed([h.row('已刪活動'),h.row('另一活动')]);
 assert.equal(h.result()[0]._duplicateKind,'exact-existing');h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:[]})});let freshKind;
 h.state.writeHook=()=>{freshKind=h.result()[0]._duplicateKind;return {ok:true,json:async()=>({ok:true,event:{id:'new'}})};};await h.submit();
 assert.equal(freshKind,'none');assert.equal(h.writes.length,1);assert.deepEqual(h.result(),[]);h.close();
});
test('Nonempty invalid AI end time is not converted into a valid guessed duration',async()=>{
 const h=setup();h.state.ai=[{title:'錯誤時段',date:'2026-12-15',startTime:'19:00',endTime:'25:00',type:'Event'}];h.run('aiCalendarImageDataUrl=OFFLINE_IMAGE;');await h.run('startAiCalendarRecognition()');
 const row=h.result()[0];assert.equal(row.endTime,'');assert.equal(row.inferredEndTime,false);assert.equal(row.invalidEndTime,true);assert.equal(row._duplicateKind,'incomplete');assert.match(row.notes,/結束時間無效/);await h.submit();assert.equal(h.writes.length,0);h.close();
});
test('Replacement file read failure clears old ready thumbnail and filename',async()=>{
 const h=setup();await h.run("handleAiCalendarImage({name:'old.png',type:'image/png',size:1})");assert.equal(h.w.aiCalendarImageDataUrl,OFFLINE_IMAGE);let reader;
 h.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};const read=h.run("handleAiCalendarImage({name:'new.png',type:'image/png',size:1})");assert.equal(h.w.aiCalendarReadPending,true);reader.onerror();await read;
 assert.equal(h.get('ai-calendar-file-name').textContent,'');assert.ok(h.get('ai-calendar-image-preview').classList.contains('hidden'));assert.equal(h.get('ai-calendar-thumbnail').getAttribute('src'),null);
 assert.equal(h.w.aiCalendarReadPending,false);assert.equal(h.w.aiCalendarImageDataUrl,'');assert.equal(h.w.aiCalendarImageName,'');assert.match(h.get('ai-calendar-error').textContent,/讀取圖片失敗/);assert.equal(h.get('btn-ai-calendar-analyze').disabled,false);h.close();
 const b=setup();await b.run("handleAiCalendarImage({name:'old.png',type:'image/png',size:1})");b.state.imageDecodeHook=()=>{throw Error('offline decode failure');};await b.run("handleAiCalendarImage({name:'broken.png',type:'image/png',size:1})");
 assert.equal(b.w.aiCalendarReadPending,false);assert.equal(b.w.aiCalendarImageDataUrl,'');assert.equal(b.w.aiCalendarImageName,'');assert.equal(b.get('ai-calendar-file-name').textContent,'');assert.equal(b.get('ai-calendar-thumbnail').getAttribute('src'),null);assert.ok(b.get('ai-calendar-image-preview').classList.contains('hidden'));assert.match(b.get('ai-calendar-error').textContent,/圖片解碼失敗/);assert.equal(b.get('btn-ai-calendar-analyze').disabled,false);assert.equal(b.requests.length,0);b.close();
});
test('Escape closes topmost settings without discarding the AI import underneath',async()=>{
 const h=setup();h.get('btn-ai-calendar-header-key').click();
 h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));assert.ok(h.get('modal-ai-settings').classList.contains('hidden'));assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));h.close();
});

test('Same month different date is flagged, another month is not; no automatic replacement', async()=>{
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F']}];h.seed([h.row('品酒體驗')]);
 assert.equal(h.result()[0]._duplicateKind,'possible-month');assert.equal(h.result()[0].include,false);await h.submit();assert.equal(h.writes.length,0);
 h.seed([h.row('品酒體驗',{date:'2027-01-02'})]);assert.equal(h.result()[0]._duplicateKind,'none');h.close();
});
test('Legacy time-only contract preserves original ID, title, type, venues and notes without exposing operation dropdown', async()=>{
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Course',venues:['1B']}];h.seed([h.row('品酒體驗',{operation:'update-time',targetId:'old',targetUpdated:'v1'})]);
 assert.equal(h.get('ai-calendar-result-list').querySelector('.ai-calendar-operation'),null);await h.submit();
 assert.equal(h.writes.length,1);const payload=h.writes[0];assert.equal(payload.action,'update');assert.equal(payload.id,'old');assert.equal(payload.expectedUpdated,'v1');assert.equal(payload.title,'品酒體驗');assert.equal(payload.type,'Course');assert.deepEqual(payload.venues,['1B']);assert.equal(payload.preserveTypes,true);assert.equal(payload.date,'2026-12-15');assert.equal(payload.startTime,'19:00');assert.ok(!('remark' in payload));assert.ok(!('sessions' in payload));h.close();
});
test('Replace uses same ID and selected new fields, never delete or create', async()=>{
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Course',venues:['1B']}];h.seed([h.row('品酒體驗',{operation:'replace',targetId:'old',targetUpdated:'v1',venues:['2F']})]);await h.submit();
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].action,'update');assert.equal(h.writes[0].id,'old');assert.equal(h.writes[0].type,'Event');assert.deepEqual(h.writes[0].venues,['2F']);assert.ok(!('remark' in h.writes[0]));h.close();
});
test('Fresh version change or deleted target stops all writes including selected new events', async()=>{
 for(const replacement of [[],[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v2',type:'Event',venues:['2F']}]]) {
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F']}];h.seed([h.row('新活動'),h.row('品酒體驗',{operation:'update-time',targetId:'old',targetUpdated:'v1'})]);
 h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:replacement})});await h.submit();assert.equal(h.writes.length,0);assert.match(h.get('ai-calendar-error').textContent,/未提交任何/);h.close();
 }
});
test('End-time-only change allows selecting exact existing event for update',async()=>{
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-15',startTime:'19:00',endTime:'20:00',updated:'v1',type:'Event',venues:['2F']}];h.seed([h.row('品酒體驗',{operation:'update-time',targetId:'old',targetUpdated:'v1',endTime:'21:00'})]);assert.equal(h.result()[0]._duplicateKind,'update-ready');await h.submit();assert.equal(h.writes.length,1);assert.equal(h.writes[0].endTime,'21:00');h.close();
});
test('Fresh month check is read-only and exposes original target choices',async()=>{
 const h=setup();h.seed([h.row('品酒體驗')]);h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F']}];await h.run('refreshAiCalendarMonthSnapshot()');assert.equal(h.writes.length,0);assert.equal(h.result()[0]._duplicateKind,'possible-month');assert.match(h.get('ai-calendar-result-list').textContent,/02\/12\/2026/);h.close();
});
test('Same target cannot be updated twice, all-day and multi-day targets are rejected',async()=>{
 for(const extra of [{allDay:true},{endDate:'2026-12-03'}]) {
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F'],...extra}];h.seed([h.row('品酒體驗',{operation:'update-time',targetId:'old',targetUpdated:'v1'})]);await h.submit();assert.equal(h.writes.length,0);h.close();
 }
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F']}];h.seed([h.row('品酒體驗',{operation:'replace',targetId:'old',targetUpdated:'v1'}),h.row('品酒體驗',{operation:'replace',targetId:'old',targetUpdated:'v1'})]);await h.submit();assert.equal(h.writes.length,0);h.close();
});
test('Bridge version conflict stays unsaved, stops later creates, and is not reported as uncertain',async()=>{
 const h=setup();h.state.feed=[{id:'old',title:'品酒體驗',date:'2026-12-02',startTime:'18:00',endTime:'19:00',updated:'v1',type:'Event',venues:['2F']}];h.seed([h.row('品酒體驗',{operation:'replace',targetId:'old',targetUpdated:'v1'}),h.row('新活動')]);h.state.writeHook=()=>({ok:true,json:async()=>({ok:false,conflict:true,error:'changed'})});await h.submit();assert.equal(h.writes.length,1);assert.ok(!h.result()[0]._importSaved);assert.ok(!h.result()[0]._importUncertain);assert.match(h.get('ai-calendar-error').textContent,/版本已改變/);h.close();
});

(async()=>{let passed=0;for(const {label,fn} of tests){try{await fn();console.log(`PASS ${++passed}: ${label}`);}catch(e){console.error(`FAIL: ${label}\n${e.stack}`);process.exitCode=1;}}console.log(`${passed}/${tests.length} offline AI calendar import cases passed. No real service contacted.`);})();
