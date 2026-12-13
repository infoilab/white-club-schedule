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
const clone = x => JSON.parse(JSON.stringify(x));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const tests=[];
const test=(label,fn)=>tests.push({label,fn});
function setup() {
  const dom = new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''), { url:'https://whiteclub-ai.invalid/', runScripts:'outside-only' });
  const w=dom.window, requests=[], writes=[], toasts=[], state={ feed:[], ai:[], refreshes:0, tokenReads:0 };
  Object.assign(w, {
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
    appStorage:{getItem:key=>({wc_custom_ai_apikey:'OFFLINE_KEY',wc_custom_ai_baseurl:'https://ai-provider.invalid/v1',wc_custom_ai_model:'offline-vision'}[key]||null)},
    eventsData:[],googleAccessToken:null,
    console:{...console,error:()=>{}},
  });
  w.fetch=async(url,options={})=>{
    requests.push({url:String(url),options});
    assert.ok(String(url).includes('.invalid/'), 'No live network allowed');
    if(String(url).includes('ai-provider')) {
      if(state.aiHook) return state.aiHook(options);
      return {ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(state.ai)}}]})};
    }
    if(options.method==='POST') {
      const payload=JSON.parse(options.body); writes.push(payload);
      if(state.writeHook) return state.writeHook(payload,writes.length);
      const event={id:`offline-${writes.length}`,title:payload.title,type:payload.type,venues:payload.venues,...payload.sessions[0]};
      state.feed.push(event);return {ok:true,json:async()=>({ok:true,event})};
    }
    if(state.readHook) return state.readHook();
    return {ok:true,json:async()=>({ok:true,events:clone(state.feed)})};
  };
  w.XMLHttpRequest=()=>{throw new Error('XHR forbidden');}; w.WebSocket=()=>{throw new Error('WebSocket forbidden');};
  w.eval(auth+publicFeed+normalizeFeed+writer+ai + `
    Object.defineProperty(window, 'aiCalendarRows', { get: () => aiCalendarRows, set: value => { aiCalendarRows = value; } });
    Object.defineProperty(window, 'aiCalendarImageDataUrl', { get: () => aiCalendarImageDataUrl, set: value => { aiCalendarImageDataUrl = value; } });
  `);
  const run=code=>w.eval(code), get=id=>w.document.getElementById(id);
  get('btn-open-ai-calendar-import').click();
  const seed=rows=>{w.__rows=rows;run('aiCalendarRows = __rows; renderAiCalendarResults();');};
  const row=(title='Workshop',extra={})=>({title,date:'2026-12-15',startTime:'19:00',endTime:'20:30',type:'Event',venues:['2F'],include:true,confidence:'high',notes:'',...extra});
  const submit=async()=>{get('btn-confirm-ai-calendar-import').click();for(let i=0;i<8;i++) await tick();};
  const result=()=>clone(run('aiCalendarRows'));
  return {dom,w,run,get,seed,row,submit,result,state,requests,writes,toasts,close:()=>dom.window.close()};
}
test('Visible top-right entry is allowed on Feed calendars, excluded from roster; six types and explicit rooms',async()=>{
 const h=setup();assert.match(html,/aiCalendarBtn\.classList\.toggle\('hidden', !isCalendarView\)/);
 assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));
 assert.equal(h.get('ai-calendar-target-type').options.length,7);assert.equal(h.get('ai-calendar-target-floor').options.length,3);
 assert.ok(h.get('ai-calendar-dropzone').contains(h.get('ai-calendar-file-input'))===false);h.close();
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
 h.run("aiCalendarImageDataUrl='data:image/png;base64,OFFLINE';");await h.run('startAiCalendarRecognition()');
 assert.equal(h.writes.length,0);assert.equal(h.requests.length,1);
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
 assert.ok(h.result().every(r=>r._importSaved&&!r.include));await h.submit();assert.equal(h.writes.length,2);h.close();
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
 const h=setup();let resolve;h.state.aiHook=()=>new Promise(r=>{resolve=r;});h.run("aiCalendarImageDataUrl='data:image/png;base64,OFFLINE';");const promise=h.run('startAiCalendarRecognition()');await tick();
 assert.equal(h.get('btn-close-ai-calendar-import').disabled,true);h.run('closeAiCalendarImportModal()');assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));assert.equal(h.get('btn-confirm-ai-calendar-import').disabled,true);
 resolve({ok:true,json:async()=>({choices:[{message:{content:'[]'}}]})});await promise;assert.equal(h.get('btn-close-ai-calendar-import').disabled,false);h.close();
 const b=setup();let reader;b.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};
 b.run("handleAiCalendarImage({name:'a.png',type:'image/png',size:1})");b.run('closeAiCalendarImportModal()');reader.onload({target:{result:'data:image/png;base64,OLD'}});assert.equal(b.run('aiCalendarImageDataUrl'),'');b.close();
});
test('Upload/paste accept valid image only; clipboard text ignored; oversized or unsupported image rejected',async()=>{
 const h=setup();h.run("handleAiCalendarImage({name:'a.svg',type:'image/svg+xml',size:1})");assert.match(h.get('ai-calendar-error').textContent,/PNG/);
 h.run("handleAiCalendarImage({name:'a.png',type:'image/png',size:16000000})");assert.match(h.get('ai-calendar-error').textContent,/15 MB/);
 let reader;h.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};
 const paste=new h.w.Event('paste',{cancelable:true});Object.defineProperty(paste,'clipboardData',{value:{items:[{type:'image/png',getAsFile:()=>({name:'clip.png',type:'image/png',size:1})}]}});h.w.dispatchEvent(paste);assert.equal(paste.defaultPrevented,true);
 reader.onload({target:{result:'data:image/png;base64,CLIP'}});assert.equal(h.get('ai-calendar-file-name').textContent,'clip.png');assert.equal(h.get('ai-calendar-thumbnail').getAttribute('src'),'data:image/png;base64,CLIP');h.close();
});
test('Unknown create cannot be discarded by replacing an image',async()=>{
 const h=setup();h.seed([h.row('未知寫入',{_importUncertain:true,include:false})]);h.run("handleAiCalendarImage({name:'again.png',type:'image/png',size:1})");
 assert.equal(h.result()[0]._importUncertain,true);assert.match(h.get('ai-calendar-error').textContent,/不可換圖/);assert.equal(h.run('aiCalendarImageDataUrl'),'');h.close();
});
test('A successful empty fresh snapshot supersedes deleted stale cached duplicates',async()=>{
 const h=setup();h.state.feed=[{id:'deleted',title:'已刪活動',date:'2026-12-15',startTime:'19:00',endTime:'20:30'}];h.seed([h.row('已刪活動'),h.row('另一活动')]);
 assert.equal(h.result()[0]._duplicateKind,'exact-existing');h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:[]})});await h.submit();
 assert.equal(h.result()[0]._duplicateKind,'none');assert.equal(h.get('ai-calendar-result-list').querySelector('.ai-calendar-include').disabled,false);h.close();
});
test('Nonempty invalid AI end time is not converted into a valid guessed duration',async()=>{
 const h=setup();h.state.ai=[{title:'錯誤時段',date:'2026-12-15',startTime:'19:00',endTime:'25:00',type:'Event'}];h.run("aiCalendarImageDataUrl='data:image/png;base64,OFFLINE';");await h.run('startAiCalendarRecognition()');
 const row=h.result()[0];assert.equal(row.endTime,'');assert.equal(row.inferredEndTime,false);assert.equal(row.invalidEndTime,true);assert.equal(row._duplicateKind,'incomplete');assert.match(row.notes,/結束時間無效/);await h.submit();assert.equal(h.writes.length,0);h.close();
});
test('Replacement file read failure clears old ready thumbnail and filename',async()=>{
 const h=setup();h.get('ai-calendar-image-preview').classList.remove('hidden');h.get('ai-calendar-file-name').textContent='old.png';h.get('ai-calendar-thumbnail').src='data:image/png;base64,OLD';let reader;
 h.w.FileReader=class{constructor(){reader=this;}readAsDataURL(){}};h.run("handleAiCalendarImage({name:'new.png',type:'image/png',size:1})");reader.onerror();
 assert.equal(h.get('ai-calendar-file-name').textContent,'');assert.ok(h.get('ai-calendar-image-preview').classList.contains('hidden'));assert.equal(h.get('ai-calendar-thumbnail').getAttribute('src'),null);h.close();
});
test('Escape closes topmost settings without discarding the AI import underneath',async()=>{
 const h=setup();h.get('modal-ai-settings').classList.remove('hidden');h.get('btn-close-ai-settings').addEventListener('click',()=>h.get('modal-ai-settings').classList.add('hidden'));
 h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));assert.ok(h.get('modal-ai-settings').classList.contains('hidden'));assert.ok(!h.get('modal-ai-calendar-import').classList.contains('hidden'));h.close();
});
(async()=>{let passed=0;for(const {label,fn} of tests){try{await fn();console.log(`PASS ${++passed}: ${label}`);}catch(e){console.error(`FAIL: ${label}\n${e.stack}`);process.exitCode=1;}}console.log(`${passed}/${tests.length} offline AI calendar import cases passed. No real service contacted.`);})();
