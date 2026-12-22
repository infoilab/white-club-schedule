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
const tests=[];
const test=(label,fn)=>tests.push({label,fn});
function setup() {
  const dom = new JSDOM(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''), { url:'https://whiteclub-ai.invalid/', runScripts:'outside-only' });
  const w=dom.window, requests=[], writes=[], toasts=[], state={ feed:[], ai:[], refreshes:0, tokenReads:0 };
  state.storage=new Map(Object.entries({wc_custom_ai_apikey:'OFFLINE_KEY',wc_custom_ai_baseurl:'https://ai-provider.invalid/v1',wc_custom_ai_model:'offline-vision'}));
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
  `);
  const run=code=>w.eval(code), get=id=>w.document.getElementById(id);
  get('btn-open-ai-calendar-import').click();
  const seed=rows=>{w.__rows=rows;run('aiCalendarRows = __rows; renderAiCalendarResults();');};
  const row=(title='Workshop',extra={})=>({title,date:'2026-12-15',startTime:'19:00',endTime:'20:30',type:'Event',venues:['2F'],include:true,confidence:'high',notes:'',...extra});
  const submit=async()=>{get('btn-confirm-ai-calendar-import').click();for(let i=0;i<8;i++) await tick();};
  const result=()=>clone(run('aiCalendarRows'));
  return {dom,w,run,get,seed,row,submit,result,state,requests,writes,toasts,close:()=>dom.window.close()};
}

// Contract helpers only: all production functions above are extracted from the current index.html.
const originalEvent = (id='original', extra={}) => ({
  id, title:'品酒體驗', date:'2026-12-02', startTime:'18:00', endTime:'19:00',
  updated:'v1', type:'Course', venues:['1B'], ...extra
});
const feedGets = h => h.requests.filter(request => request.url.includes('calendar-bridge.invalid/') && (!request.options.method || request.options.method === 'GET'));
const cardAt = (h, index=0) => h.get('ai-calendar-result-list').querySelector(`[data-ai-calendar-row="${index}"]`);
const replaceAt = (h, index=0) => {
  const button=cardAt(h,index)?.querySelector('.ai-calendar-replace');
  assert.ok(button, `Row ${index + 1} must have .ai-calendar-replace`);
  assert.equal(button.textContent.trim(), h.result()[index]._importSaved ? '已修改原活動' : '修改原活動', 'Replacement button must use the approved concise label');
  return button;
};
const targetAt = (h, index=0) => cardAt(h,index)?.querySelector('.ai-calendar-target');
const isVisible = element => {
  if (!element) return false;
  for (let current=element;current;current=current.parentElement) {
    if (current.hidden || current.classList.contains('hidden') || current.style.display === 'none' || current.style.visibility === 'hidden') return false;
  }
  return true;
};
const settle = async () => { for(let i=0;i<12;i++) await tick(); };
const clickReplace = async (h,index=0) => { replaceAt(h,index).click(); await settle(); if (isVisible(h.get('modal-ai-calendar-review'))) { assert.equal(h.writes.length,0,'Review opens before any Calendar write'); h.get('btn-confirm-ai-calendar-review').click(); await settle(); } };
const recognize = async (h, rows, fresh=h.state.feed) => {
  h.state.ai=clone(rows);
  if (fresh !== null) h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:clone(fresh)})});
  h.run("aiCalendarImageDataUrl='data:image/png;base64,OFFLINE';aiCalendarImageName='offline-schedule.png';");
  await h.run('startAiCalendarRecognition()');
  await settle();
};
const withHarness = async fn => { const h=setup();try { await fn(h); } finally { h.close(); } };
const assertUpdate = (h, id, version='v1') => {
  assert.equal(h.writes.length,1,'Exactly one Calendar POST is allowed');
  const payload=h.writes[0];
  assert.equal(payload.action,'update','Replacement must not delete/create');
  assert.equal(payload.id,id,'Original ID must be retained');
  assert.equal(payload.expectedUpdated,version,'Fresh target version must guard the update');
  assert.equal(payload.idToken,'OFFLINE_TOKEN');
  for (const field of ['remark','sessions','seriesId']) assert.ok(!(field in payload),`Replacement must not send ${field}`);
  return payload;
};
const keepDraft = (h,before,index=1) => {
  assert.equal(h.result().length,before.length,'Single-row replacement must not clear other drafts');
  assert.deepEqual(h.result()[index],before[index],'Other draft row, including include/edits, must stay intact');
  assert.equal(h.run('aiCalendarImageDataUrl'),'data:image/png;base64,OFFLINE','Screenshot must remain with pending drafts');
};
const assertUnifiedRows = (h, count) => {
  const list=h.get('ai-calendar-result-list');
  assert.equal(list.children.length,count,'The result list must contain only direct event rows');
  assert.deepEqual([...list.children].map(row=>row.dataset.aiCalendarRow),Array.from({length:count},(_,index)=>String(index)),'Draft order must remain stable');
  for(const row of list.children) assert.ok(row.classList.contains('ai-calendar-review-row'),'Every direct event row must have the compact review class');
  assert.equal(list.querySelector('section'),null,'No separate new/similar sections');
};
const assertHighlight = (h, index, expected) => {
  const row=cardAt(h,index);
  assert.equal(row.classList.contains('ai-calendar-highlight'),expected,`Row ${index + 1} highlights only an original schedule conflict`);
  if(!expected) assert.ok(!row.querySelector('.ai-calendar-status').classList.contains('text-red-700'),'Neutral rows must not have a red duplicate status');
};
const comparisonAt = (h, index=0) => {
  const comparison=cardAt(h,index).querySelector('.ai-calendar-comparison');
  assert.ok(comparison,'Compact row must contain its original → new timing comparison');
  return comparison.textContent.replace(/\s+/g,' ').trim();
};
const editAt = (h, selector, value, index=0) => {
  const input=cardAt(h,index).querySelector(selector);assert.ok(input,`${selector} must remain editable`);
  input.value=value;input.dispatchEvent(new h.w.Event(input.type==='text'?'input':'change',{bubbles:true}));
};

test('Recognition automatically awaits a no-store fresh Feed GET and performs zero Calendar writes',()=>withHarness(async h=>{
  const fresh=[originalEvent()];
  let release;
  h.state.ai=[h.row('品酒體驗')];
  h.state.readHook=()=>new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({ok:true,events:clone(fresh)})});});
  h.run("aiCalendarImageDataUrl='data:image/png;base64,OFFLINE';");
  let completed=false;
  const recognition=h.run('startAiCalendarRecognition()').then(()=>{completed=true;});
  try {
    await settle();
    assert.equal(feedGets(h).length,1,'Successful recognition must automatically request the fresh Feed');
    assert.equal(completed,false,'Recognition must await the Feed snapshot, not fire and forget');
    assert.equal(h.writes.length,0);
    const request=feedGets(h)[0];
    assert.equal(request.options.cache,'no-store');
    assert.match(request.url,/[?&]refresh=1(?:&|$)/);
    assert.equal(h.state.tokenReads,0,'Read-only recognition must not obtain a write token');
  } finally { if(release) release();await recognition; }
  assert.equal(h.writes.length,0);
  assert.equal(h.requests.length,2,'Recognition should only send the AI request and the fresh Feed GET');
  assert.equal(h.w.aiCalendarFreshEvents.length,1);
  assert.equal(h.w.aiCalendarFreshEvents[0].id,'original');
  assert.equal(h.result()[0]._duplicateKind,'possible-month');
}));

test('Simplified UI has no manual check-month button or operation dropdown, but a replacement button on every row',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('完全不同的新活動')],[originalEvent()]);
  assert.equal(h.get('btn-ai-calendar-check-month'),null,'Fresh checking must be automatic, not a manual button');
  assert.equal(h.get('ai-calendar-result-list').querySelector('.ai-calendar-operation'),null,'No operation dropdown');
  replaceAt(h,0);replaceAt(h,1);
  assert.equal(isVisible(targetAt(h,0)),false,'Target choice must not be visible before the first replacement click');
  assert.equal(h.writes.length,0);
}));

test('Fresh snapshot supersedes stale display cache and explicit preview confirmation updates its unique candidate',()=>withHarness(async h=>{
  h.state.feed=[originalEvent('stale-cache',{updated:'stale-version'})];
  const fresh=[originalEvent('fresh-id',{updated:'fresh-version'})];
  await recognize(h,[h.row('品酒體驗'),h.row('另一項已編輯草稿',{notes:'不可丟失',venues:['1S','2F']})],fresh);
  assert.equal(h.w.aiCalendarFreshEvents?.[0]?.id,'fresh-id','Fresh snapshot must replace cached candidates');
  const before=h.result();
  const button=replaceAt(h);assert.equal(button.disabled,false);
  assert.equal(isVisible(targetAt(h)),false);
  await clickReplace(h);
  const payload=assertUpdate(h,'fresh-id','fresh-version');
  assert.equal(payload.date,'2026-12-15');assert.equal(payload.startTime,'19:00');assert.equal(payload.endTime,'20:30');
  assert.equal(payload.type,'Event');assert.deepEqual(payload.venues,['2F']);
  keepDraft(h,before);
}));

test('Unique replacement delegates importAiCalendarToFeed(onlyRow) with replace/target/include and never submits another included row',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('另項仍選取的新活動',{notes:'待核對',venues:['1S']})],[originalEvent()]);
  assert.equal(h.result()[1].include,true,'Control row must actually be included');
  assert.equal(h.run('typeof importAiCalendarToFeed'),'function','Single-row-capable importer must exist');
  h.run(`
    window.__singleCalls=[];
    const originalSingleImporter=importAiCalendarToFeed;
    importAiCalendarToFeed=async function(row) {
      window.__singleCalls.push({isSameRow:row===aiCalendarRows[0],operation:row?.operation,targetId:row?.targetId,include:row?.include});
      return originalSingleImporter.apply(this,arguments);
    };
  `);
  const before=h.result();
  await clickReplace(h);
  assert.equal(h.w.__singleCalls.length,1,'Button must call the single-row importer exactly once');
  assert.deepEqual(clone(h.w.__singleCalls[0]),{isSameRow:true,operation:'replace',targetId:'original',include:true});
  assertUpdate(h,'original');keepDraft(h,before);
  assert.equal(h.result()[0]._importSaved,true);
  assert.equal(h.result()[0].include,false);
}));

test('Fresh empty snapshot does not reuse a deleted stale-cache replacement candidate',()=>withHarness(async h=>{
  h.state.feed=[originalEvent('deleted-cache')];
  await recognize(h,[h.row('品酒體驗')],[]);
  assert.deepEqual(clone(h.w.aiCalendarFreshEvents),[],'An empty fresh snapshot must supersede stale cache');
  assert.equal(h.result()[0]._duplicateKind,'none');
  await clickReplace(h);
  assert.equal(h.writes.length,0,'A replacement click with no fresh target must not create an event');
  assert.equal(h.result().length,1);
  assert.ok(!h.result()[0].targetId);
}));

test('Long name with one OCR typo matches its original, but unrelated courses in the month are not candidates',()=>withHarness(async h=>{
  const original='深度認識人工智能與日常生活應用工作坊';
  const typo='深度認識人工智熊與日常生活應用工作坊';
  const fresh=[originalEvent('ocr-original',{title:original}),
    originalEvent('coffee',{title:'咖啡沖調技巧與手沖風味入門工作坊'}),
    originalEvent('wine',{title:'法國紅白葡萄酒品鑑與餐酒搭配工作坊'}),
    originalEvent('egypt',{title:'古埃及象形文字閱讀與文化探索工作坊'})];
  await recognize(h,[h.row(typo,{type:'Course'}),h.row('保留新草稿')],fresh);
  h.w.__fuzzyRow=h.result()[0];h.w.__fuzzyEvents=fresh;
  const matches=clone(h.run('getAiCalendarMonthMatches(__fuzzyRow,__fuzzyEvents)'));
  assert.deepEqual(matches.map(event=>event.id),['ocr-original'],'Similarity must accept one OCR typo without matching every course');
  assertHighlight(h,0,false,'Fuzzy-only title candidates must not be highlighted as exact same-name conflicts');
  const before=h.result();await clickReplace(h);
  const payload=assertUpdate(h,'ocr-original');assert.equal(payload.title,typo);keepDraft(h,before);
}));

test('Multiple similar candidates are never guessed: first click reveals choices, selection alone does not write, second click updates only chosen ID',()=>withHarness(async h=>{
  const fresh=[originalEvent('first',{date:'2026-12-02',updated:'v-first'}),originalEvent('second',{date:'2026-12-09',updated:'v-second'})];
  await recognize(h,[h.row('品酒體驗'),h.row('另一項選取草稿',{notes:'仍待處理'})],fresh);
  const before=h.result();
  assert.equal(isVisible(targetAt(h)),false);
  await clickReplace(h);
  assert.equal(h.writes.length,0,'First click must not guess among multiple candidates');
  assert.ok(!h.result()[0].targetId,'No candidate may be silently preselected');
  const target=targetAt(h);assert.ok(isVisible(target),'First click must expose .ai-calendar-target');
  assert.equal(target.value,'');
  assert.deepEqual([...target.options].filter(option=>option.value&&!option.disabled).map(option=>option.value).sort(),['first','second']);
  await clickReplace(h);assert.equal(h.writes.length,0,'Another click without selection still must not write');
  const currentTarget=targetAt(h);currentTarget.value='second';currentTarget.dispatchEvent(new h.w.Event('change'));await settle();
  assert.equal(h.writes.length,0,'Choosing the target alone must not submit');
  assert.equal(h.result()[0].targetId,'second');
  await clickReplace(h);
  assertUpdate(h,'second','v-second');keepDraft(h,before);
  assert.ok(h.writes.every(payload=>payload.id==='second'),'No other candidate may be updated');
}));

test('Same title in another month is not a replacement candidate and a replacement click cannot create/delete',()=>withHarness(async h=>{
  const fresh=[originalEvent('previous',{date:'2026-11-02'}),originalEvent('next',{date:'2027-01-02'})];
  await recognize(h,[h.row('品酒體驗')],fresh);
  h.w.__monthRow=h.result()[0];h.w.__monthEvents=fresh;
  assert.deepEqual(clone(h.run('getAiCalendarMonthMatches(__monthRow,__monthEvents)')),[]);
  assert.equal(h.result()[0]._duplicateKind,'none');
  await clickReplace(h);
  assert.equal(h.writes.length,0);assert.equal(h.result().length,1);
  assert.ok(!h.result()[0].targetId);
}));

test('Fresh read failure retains recognized drafts, disables replacement and batch submit, and performs no Calendar write',()=>withHarness(async h=>{
  h.state.feed=[originalEvent('stale-cache')];
  h.state.readHook=()=>{throw new Error('offline fresh Feed unavailable');};
  await recognize(h,[h.row('品酒體驗'),h.row('另一項選取草稿')],null);
  assert.equal(feedGets(h).length,1,'Recognition must attempt its automatic fresh read');
  assert.equal(h.writes.length,0);assert.equal(h.result().length,2);
  assert.equal(h.run('aiCalendarImageDataUrl'),'data:image/png;base64,OFFLINE');
  assert.match(h.get('ai-calendar-error').textContent,/(草稿.*保留|保留.*草稿)/,'Read failure must explicitly say the draft is retained');
  for(let index=0;index<2;index++) assert.equal(replaceAt(h,index).disabled,true,'No stale-cache replacement after fresh read failure');
  assert.equal(h.get('btn-confirm-ai-calendar-import').disabled,true,'Batch submission must fail closed');
  const before=h.result();await clickReplace(h);await h.submit();
  await h.run('importAiCalendarToFeed()');
  assert.equal(h.writes.length,0);assert.deepEqual(h.result(),before);
}));

test('Bridge version conflict never deletes/creates, keeps failed replacement unsaved and preserves other selected drafts',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('其他選取草稿',{notes:'不可以清掉',venues:['1S','1B']})],[originalEvent()]);
  h.state.writeHook=()=>({ok:true,json:async()=>({ok:false,conflict:true,error:'offline version changed'})});
  const before=h.result();await clickReplace(h);
  assertUpdate(h,'original');keepDraft(h,before);
  assert.ok(!h.result()[0]._importSaved,'A rejected update is not saved');
  assert.ok(!h.result()[0]._importUncertain,'A definite conflict is not an uncertain write');
  assert.match(h.get('ai-calendar-error').textContent,/版本.*(改變|變更)|衝突/);
  assert.equal(h.result()[1].include,true,'Other included drafts must not be submitted or deselected');
}));

test('Successful replacement is locked and cannot be resent by the button or batch confirmation',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('未選取保留草稿')],[originalEvent()]);
  const rows=h.result();rows[1].include=false;h.seed(rows);
  const before=h.result();await clickReplace(h);assertUpdate(h,'original');keepDraft(h,before);
  assert.equal(h.result()[0]._importSaved,true);
  assert.equal(replaceAt(h).disabled,true,'Saved row replacement must be disabled');
  await clickReplace(h);await h.submit();assert.equal(h.writes.length,1,'Saved replacement must not be resent');
  assert.equal(h.result().length,2);
}));

test('Uncertain replacement is locked and cannot be resent; other drafts remain untouched',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('未選取保留草稿',{notes:'仍然存在'})],[originalEvent()]);
  const rows=h.result();rows[1].include=false;h.seed(rows);
  h.state.writeHook=()=>{throw new Error('offline connection lost after POST');};
  const before=h.result();await clickReplace(h);assertUpdate(h,'original');keepDraft(h,before);
  assert.equal(h.result()[0]._importUncertain,true);assert.ok(!h.result()[0]._importSaved);
  assert.equal(replaceAt(h).disabled,true,'Uncertain row replacement must be disabled');
  await clickReplace(h);await h.submit();assert.equal(h.writes.length,1,'Unknown result must never auto-retry');
  keepDraft(h,before);
}));

test('A target already replaced by another row cannot be reused in the same screenshot draft',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('品酒體驗',{date:'2026-12-22'})],[originalEvent()]);
  await clickReplace(h,0);assertUpdate(h,'original');
  assert.equal(replaceAt(h,1).disabled,true,'Do not overwrite the first successful replacement with a second draft');
  await clickReplace(h,1);assert.equal(h.writes.length,1);assert.equal(h.result().length,2);
}));

test('Retrying a failed automatic check only reads the Feed and never re-sends the screenshot to AI',()=>withHarness(async h=>{
  h.state.feed=[originalEvent()];h.state.readHook=()=>{throw Error('offline Feed');};
  await recognize(h,[h.row('品酒體驗')],null);
  const aiCount=h.requests.filter(request=>request.url.includes('ai-provider')).length;
  assert.equal(h.get('ai-calendar-analyze-text').textContent,'重試日曆檢查');
  h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:[originalEvent()]})});
  await h.run('startAiCalendarRecognition()');
  assert.equal(h.requests.filter(request=>request.url.includes('ai-provider')).length,aiCount);
  assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0);
}));

test('Different explicit lesson numbers do not become fuzzy same-name candidates',()=>withHarness(async h=>{
  h.w.__left='古文 L17 第5期 A場 1/4';h.w.__right='古文 L18 第5期 A場 2/4';
  assert.equal(h.run('titlesAreSimilarForDuplicate(__left,__right)'),false);
  h.w.__right='古文 L17 第5期 A場 1／4';
  assert.equal(h.run('titlesAreSimilarForDuplicate(__left,__right)'),true);
}));

test('Changed or removed target at the button preflight stops all writes and preserves other drafts',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('保留其他項',{notes:'不提交'})],[originalEvent()]);
  h.state.readHook=()=>({ok:true,json:async()=>({ok:true,events:[originalEvent('original',{updated:'v2'})]})});
  const before=h.result();await clickReplace(h);assert.equal(h.writes.length,0);keepDraft(h,before);
  assert.match(h.get('ai-calendar-error').textContent,/未提交任何/);
  assert.ok(!h.result()[0].targetId);assert.equal(h.result()[0].operation,'create');
}));


test('Review board is a unified compact list with a concise original → new comparison and neutral new rows',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('全新日本文化活動')],[originalEvent()]);
  assertUnifiedRows(h,2);assert.equal(h.get('ai-calendar-result-count').textContent,'2');
  assert.equal(cardAt(h).querySelector('.ai-calendar-name').textContent,'品酒體驗');
  assert.match(cardAt(h).querySelector('.ai-calendar-schedule').textContent,/19:00\s*[–—-]\s*20:30/);
  assert.match(comparisonAt(h),/18:00\s*[–—-]\s*19:00.*→.*19:00\s*[–—-]\s*20:30/);
  assertHighlight(h,0,true);assertHighlight(h,1,false);
  assert.match(cardAt(h,1).querySelector('.ai-calendar-status').textContent,/新增|新活動/);
  assert.equal(h.writes.length,0);
}));
test('Compact review rows retain all original editable fields inside collapsed details',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗',{notes:'名稱請核對'})],[originalEvent()]);
  const row=cardAt(h),editor=row.querySelector('.ai-calendar-editor');
  assert.ok(editor,'Row must retain a details editor');assert.equal(editor.tagName,'DETAILS');assert.equal(editor.open,false,'Editor must initially be collapsed');
  assert.equal(editor.querySelector('summary').textContent.trim(),'編輯資料');
  for(const selector of ['.ai-calendar-title','.ai-calendar-date','.ai-calendar-start','.ai-calendar-end','.ai-calendar-type','.ai-calendar-venue']) assert.ok(editor.querySelector(selector),`${selector} must be preserved inside the editor`);
  for(const selector of ['.ai-calendar-name','.ai-calendar-schedule','.ai-calendar-status','.ai-calendar-add','.ai-calendar-replace']) {
    assert.ok(row.querySelector(selector),`${selector} must remain in the compact main row`);
    assert.ok(!editor.contains(row.querySelector(selector)),`${selector} must not be hidden inside the collapsed editor`);
  }
  assert.match(row.textContent,/名稱請核對/);editor.open=true;
  editAt(h,'.ai-calendar-end','21:00');assert.equal(h.result()[0].endTime,'21:00');assert.match(row.querySelector('.ai-calendar-schedule').textContent,/21:00/);
  assert.equal(editor.open,true,'Editing must not reset or replace the open details element');assert.equal(h.writes.length,0);
}));
test('Same normalized name with changed time is highlighted and displays concise original → new timing',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒 體驗！')],[originalEvent('original',{date:'2026-12-15'})]);
  assertUnifiedRows(h,1);assertHighlight(h,0,true);assert.match(h.result()[0]._duplicateKind,/^possible/);
  assert.match(cardAt(h).querySelector('.ai-calendar-status').textContent,/時間不同/);
  assert.match(comparisonAt(h),/18:00\s*[–—-]\s*19:00.*→.*19:00\s*[–—-]\s*20:30/);
  assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0);
}));
test('Same name with changed date within the original month highlights with DD/MM/YYYY old → new dates',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗')],[originalEvent('original',{date:'2026-12-14',startTime:'19:00',endTime:'20:30'})]);
  assertHighlight(h,0,true);assert.equal(h.result()[0]._duplicateKind,'possible-month');
  assert.match(cardAt(h).querySelector('.ai-calendar-status').textContent,/日期不同/);
  assert.match(comparisonAt(h),/14\/12\/2026.*→.*15\/12\/2026/);
  assert.match(cardAt(h).querySelector('.ai-calendar-schedule').textContent,/15\/12\/2026/);
  assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0);
}));
test('Same date/start but differing END is a highlighted, updateable conflict rather than exact-existing',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('保留草稿')],[originalEvent('original',{date:'2026-12-15',startTime:'19:00',endTime:'20:00'})]);
  const before=h.result();assertHighlight(h,0,true);assert.match(before[0]._duplicateKind,/^possible/);
  assert.match(cardAt(h).querySelector('.ai-calendar-status').textContent,/時間不同/);
  assert.match(comparisonAt(h),/19:00\s*[–—-]\s*20:00.*→.*19:00\s*[–—-]\s*20:30/);
  assert.equal(replaceAt(h).disabled,false);await clickReplace(h);
  const payload=assertUpdate(h,'original');assert.equal(payload.date,'2026-12-15');assert.equal(payload.startTime,'19:00');assert.equal(payload.endTime,'20:30');keepDraft(h,before);
  assert.equal(replaceAt(h).textContent.trim(),'已修改原活動');
}));
test('Exact date/start/END remains neutral 已存在 with skip action and no visible create or replacement',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗')],[originalEvent('original',{date:'2026-12-15',startTime:'19:00',endTime:'20:30'})]);
  assertUnifiedRows(h,1);assertHighlight(h,0,false);assert.equal(h.result()[0]._duplicateKind,'exact-existing');assert.equal(h.result()[0].include,false);
  assert.equal(cardAt(h).querySelector('.ai-calendar-status').textContent.trim(),'日期時間相同 · 已存在');
  const skip=cardAt(h).querySelector('.ai-calendar-skip');assert.ok(isVisible(skip));assert.equal(skip.textContent.trim(),'略過');
  assert.equal(isVisible(cardAt(h).querySelector('.ai-calendar-add')),false);assert.equal(isVisible(cardAt(h).querySelector('.ai-calendar-replace')),false);
  await h.submit();assert.equal(h.writes.length,0,'An exact original must never be recreated');
}));
test('An exact schedule among multiple same-name candidates overrides other date/time differences and stays neutral',()=>withHarness(async h=>{
  const exact=originalEvent('exact',{date:'2026-12-15',startTime:'19:00',endTime:'20:30'});
  const differentDate=originalEvent('different-date',{date:'2026-12-02'}),differentEnd=originalEvent('different-end',{date:'2026-12-15',startTime:'19:00',endTime:'21:00'});
  for(const fresh of [[differentDate,differentEnd,exact],[exact,differentEnd,differentDate]]) {
    await recognize(h,[h.row('品酒體驗')],fresh);assertUnifiedRows(h,1);assertHighlight(h,0,false);
    assert.equal(h.result()[0]._duplicateKind,'exact-existing');assert.equal(h.result()[0].include,false);assert.ok(!h.result()[0].targetId,'No non-exact candidate may be selected silently');
    assert.equal(cardAt(h).querySelector('.ai-calendar-status').textContent.trim(),'日期時間相同 · 已存在');
    assert.equal(isVisible(cardAt(h).querySelector('.ai-calendar-replace')),false);assert.equal(isVisible(targetAt(h)),false);
    assert.equal(h.writes.length,0);
  }
}));
test('A truly new event is neutral with visible add action and no misleading timing-change comparison',()=>withHarness(async h=>{
  await recognize(h,[h.row('全新香水工作坊')],[originalEvent()]);assertUnifiedRows(h,1);assertHighlight(h,0,false);
  assert.equal(h.result()[0]._duplicateKind,'none');assert.equal(cardAt(h).querySelector('.ai-calendar-name').textContent,'全新香水工作坊');
  assert.match(cardAt(h).querySelector('.ai-calendar-status').textContent,/新活動|新增/);assert.ok(isVisible(cardAt(h).querySelector('.ai-calendar-add')));
  assert.equal(cardAt(h).querySelector('.ai-calendar-add').disabled,false);assert.equal(isVisible(cardAt(h).querySelector('.ai-calendar-replace')),false);
  assert.doesNotMatch(comparisonAt(h),/→/);assert.equal(h.writes.length,0);
}));
test('Compact summary counts schedule conflicts, exact originals and new events without grouped counters',()=>withHarness(async h=>{
  const fresh=[originalEvent('time',{title:'時間改動',date:'2026-12-15'}),originalEvent('date',{title:'日期改動',date:'2026-12-14',startTime:'19:00',endTime:'20:30'}),originalEvent('exact',{title:'完全相同',date:'2026-12-15',startTime:'19:00',endTime:'20:30'})];
  await recognize(h,[h.row('時間改動'),h.row('日期改動'),h.row('完全相同'),h.row('全新活動')],fresh);
  assertUnifiedRows(h,4);assert.equal(h.get('ai-calendar-result-count').textContent,'4');
  [true,true,false,false].forEach((expected,index)=>assertHighlight(h,index,expected));
  const summary=h.get('ai-calendar-dedupe-summary').textContent;
  assert.match(summary,/2\s*項需核對/);assert.match(summary,/1\s*項已存在/);assert.match(summary,/1\s*項新增/);assert.equal(h.writes.length,0);
}));
test('Inferred 90-minute END participates in exact matching and live start edits update duration and highlight',()=>withHarness(async h=>{
  const fresh=originalEvent('original',{date:'2026-12-15',startTime:'19:00',endTime:'20:30'});
  await recognize(h,[h.row('品酒體驗',{endTime:''})],[fresh]);assert.equal(h.result()[0].inferredEndTime,true);assert.equal(h.result()[0].endTime,'20:30');
  assert.equal(h.result()[0]._duplicateKind,'exact-existing');assertHighlight(h,0,false);assert.match(cardAt(h).querySelector('.ai-calendar-schedule').textContent,/19:00\s*[–—-]\s*20:30/);
  editAt(h,'.ai-calendar-start','19:15');assert.equal(h.result()[0].endTime,'20:45');assert.equal(cardAt(h).querySelector('.ai-calendar-end').value,'20:45');assertHighlight(h,0,true);
  assert.match(comparisonAt(h),/19:00\s*[–—-]\s*20:30.*→.*19:15\s*[–—-]\s*20:45/);
  editAt(h,'.ai-calendar-start','19:00');assertHighlight(h,0,false);assert.equal(h.result()[0]._duplicateKind,'exact-existing');assert.equal(h.result()[0].endTime,'20:30');
  editAt(h,'.ai-calendar-end','21:00');assert.equal(h.result()[0].inferredEndTime,false);assertHighlight(h,0,true);
  assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0);
}));
test('Missing END inferred to a different original duration is highlighted, not skipped as an exact start match',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗',{endTime:''})],[originalEvent('original',{date:'2026-12-15',startTime:'19:00',endTime:'20:00'})]);
  assert.equal(h.result()[0].inferredEndTime,true);assert.equal(h.result()[0].endTime,'20:30');assert.match(h.result()[0]._duplicateKind,/^possible/);assertHighlight(h,0,true);
  assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0);
}));
test('Replacement preview shows old vs new information; return-to-edit and Escape make zero writes',()=>withHarness(async h=>{
  await recognize(h,[h.row('品酒體驗'),h.row('仍待新增')],[originalEvent()]);const before=h.result();
  replaceAt(h).click();await settle();assert.ok(isVisible(h.get('modal-ai-calendar-review')));assert.equal(h.writes.length,0);
  assert.match(h.get('ai-calendar-review-original').textContent,/2026-12-02 18:00–19:00/);
  assert.match(h.get('ai-calendar-review-draft').textContent,/2026-12-15 19:00–20:30/);
  assert.match(h.get('ai-calendar-review-warning').textContent,/原 ID 及備註/);assert.equal(h.get('btn-confirm-ai-calendar-import').disabled,true);
  h.get('btn-cancel-ai-calendar-review').click();await settle();assert.deepEqual(h.result(),before);assert.equal(h.writes.length,0);
  replaceAt(h).click();await settle();h.w.document.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.ok(!isVisible(h.get('modal-ai-calendar-review')));assert.ok(isVisible(h.get('modal-ai-calendar-import')));assert.deepEqual(h.result(),before);assert.equal(h.writes.length,0);
}));
test('Individual new button previews before create, preserves other drafts and cannot repeat saved row',()=>withHarness(async h=>{
  await recognize(h,[h.row('全新活動'),h.row('其他草稿')],[]);const before=h.result();
  cardAt(h).querySelector('.ai-calendar-add').click();await settle();assert.equal(h.writes.length,0);assert.ok(isVisible(h.get('modal-ai-calendar-review')));
  assert.match(h.get('ai-calendar-review-original').textContent,/新增一項/);h.get('btn-confirm-ai-calendar-review').click();await settle();
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].action,'create');keepDraft(h,before);assert.equal(cardAt(h).querySelector('.ai-calendar-add').disabled,true);
}));
test('Review snapshots cannot silently write changed draft fields or changed login',()=>withHarness(async h=>{
  for(const field of ['draft','login']){
    await recognize(h,[h.row('品酒體驗')],[originalEvent()]);replaceAt(h).click();await settle();assert.equal(h.writes.length,0);
    if(field==='draft')h.run("aiCalendarRows[0].startTime='19:30'");else h.w.cloudAuthGeneration++;
    h.get('btn-confirm-ai-calendar-review').click();await settle();assert.equal(h.writes.length,0);assert.match(h.get('ai-calendar-error').textContent,/重新核對確認/);
  }
}));
test('Editing title/date dynamically refreshes compact name, schedule and highlight without moving rows or writing',()=>withHarness(async h=>{
  const fresh=originalEvent('original',{date:'2026-12-15',startTime:'19:00',endTime:'20:30'});
  await recognize(h,[h.row('全新活動'),h.row('保留第二項')],[fresh]);const first=cardAt(h);
  assertUnifiedRows(h,2);assertHighlight(h,0,false);
  editAt(h,'.ai-calendar-title','品酒體驗');assert.equal(cardAt(h),first);
  assert.equal(first.querySelector('.ai-calendar-name').textContent,'品酒體驗');assert.equal(h.result()[0]._duplicateKind,'exact-existing');assertHighlight(h,0,false);
  assert.match(first.querySelector('.ai-calendar-status').textContent,/已存在/);
  editAt(h,'.ai-calendar-date','2026-12-16');assertHighlight(h,0,true);assert.equal(h.result()[0]._duplicateKind,'possible-month');
  assert.match(first.querySelector('.ai-calendar-schedule').textContent,/2026-12-16|16\/12\/2026|12[\/月-]16/);assert.match(comparisonAt(h),/→/);
  editAt(h,'.ai-calendar-date','2026-12-15');assertHighlight(h,0,false);assert.equal(h.result()[0]._duplicateKind,'exact-existing');
  editAt(h,'.ai-calendar-date','2027-01-15');assertHighlight(h,0,false);assert.equal(h.result()[0]._duplicateKind,'none');
  assert.match(first.querySelector('.ai-calendar-schedule').textContent,/2027-01-15|15\/01\/2027|0?1[\/月-]15/);
  editAt(h,'.ai-calendar-date','2026-12-16');assertHighlight(h,0,true);
  editAt(h,'.ai-calendar-title','另一個全新名稱');assertHighlight(h,0,false);assert.equal(first.querySelector('.ai-calendar-name').textContent,'另一個全新名稱');
  assertUnifiedRows(h,2);assert.equal(cardAt(h),first,'Editing must retain the original direct row and list order');assert.equal(h.writes.length,0);
}));

test('Long bracketed subjects with small hook differences are review candidates, never silently merged',()=>withHarness(async h=>{
  const title='【探索海洋】海洋生物與環境的秘密';
  await recognize(h,[h.row(title)],[originalEvent('subject',{title:'Host-【深度文化】探索海洋生物與環境的秘密'})]);
  assertUnifiedRows(h,1);assertHighlight(h,0,false);assert.equal(replaceAt(h).disabled,false);assert.equal(h.writes.length,0,'Fuzzy candidates stay neutral but retain safe manual replacement');
  h.w.__a='【課堂1】海洋生物與環境的秘密';h.w.__b='【課堂2】海洋生物與環境的秘密';assert.equal(h.run('titlesAreSimilarForDuplicate(__a,__b)'),false);
  h.w.__a='【咖啡工作坊】生活體驗';h.w.__b='【閱讀沙龍】生活體驗';assert.equal(h.run('titlesAreSimilarForDuplicate(__a,__b)'),false);
}));

(async()=>{
  let passed=0;
  for(const {label,fn} of tests) {
    try { await fn();console.log(`PASS ${++passed}: ${label}`); }
    catch(error) { console.error(`FAIL: ${label}\n${error.stack}`);process.exitCode=1; }
  }
  console.log(`${passed}/${tests.length} offline AI simple replacement cases passed. No real service contacted.`);
})();
