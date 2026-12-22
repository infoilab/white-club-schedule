#!/usr/bin/env node
'use strict';
// Finite offline UI check. Only local Tailwind vendor and logo are served; every other network request is blocked.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),harness=process.env.WHITECLUB_UI_HARNESS||path.resolve(root,'..','white-club-ui-tests');
const {chromium}=require(require.resolve('playwright',{paths:[harness]}));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ai=html.slice(html.indexOf('    // ==================== VOLINK AI 智慧填表與海報辨識'),html.indexOf('    // ==================== VOLINK AI 參數管理'));
const settings=html.slice(html.indexOf('    // ==================== VOLINK AI 參數管理'),html.indexOf("    document.getElementById('select-model-preset')"));
const fixture=html.replace(/<script\b(?![^>]*cdn\.tailwindcss)[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script>
let FEED_MODE=true,FORMAL_FEED=true,ILAB_TEST_MODE=false,cloudSyncReady=true,cloudAuthGeneration=0,cloudUser={};
let currentStartDate=new Date('2026-12-13T00:00:00');
const EVENT_TYPES=[['Event','活動'],['Course','課程'],['Visit','參觀／Booking'],['Notice','通知'],['Misc','其他'],['Other','Titanic']].map(([key,label])=>({key,label}));
const VENUES=[['1S','1/F 細房'],['1B','1/F 大房'],['2F','2/F']].map(([key,label])=>({key,label})),DEFAULT_VENUE='2F';
const appStorage={getItem:()=>null},getAllEvents=()=>[],safeCreateIcons=()=>{},showToast=()=>{},beginBusy=()=>1,endBusy=()=>{},approvedCloudUser=()=>true;
function fetchCalendarFeed(){throw Error('OFFLINE unexpected feed');} function sendCalendarWrite(){throw Error('OFFLINE unexpected write');}
${ai}
${settings}
window.seedAiLayout=()=>{aiCalendarFreshEvents=[{id:'one',title:'【古老密語】北歐神話的盧恩符文：活動名稱完整核對',date:'2026-12-12',startTime:'19:00',endTime:'20:30',updated:'v1',type:'Event',venues:['2F']},{id:'two',title:'【古老密語】北歐神話的盧恩符文：活動名稱完整核對',date:'2026-12-13',startTime:'19:00',endTime:'20:30',updated:'v1',type:'Event',venues:['2F']}];aiCalendarRows=[{title:'【古老密語】北歐神話的盧恩符文：活動名稱完整核對',date:'2026-12-15',startTime:'19:00',endTime:'20:30',type:'Event',venues:['1B','2F'],include:true,confidence:'low',notes:'時間請核對',inferredEndTime:true}];renderAiCalendarResults();};
window.getAiLayoutDraft=()=>JSON.stringify(aiCalendarRows);
</script></body>`);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const errors=[],blocked=[],records=[];
 try{
  for(const width of [1440,730,640,375,320]){
   const page=await browser.newPage({viewport:{width,height:1000},locale:'en-GB'});page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url==='https://whiteclub-layout.invalid/')return route.fulfill({contentType:'text/html',body:fixture});
    if(url.includes('cdn.tailwindcss.com/3.4.17'))return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(harness,'vendor/tailwind-3.4.17.js'))});
    if(url.includes('white%20club')||url.includes('white club'))return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(root,'white club 深 pink@1200x.png'))});
    blocked.push(url);return route.abort();
   });
   await page.goto('https://whiteclub-layout.invalid/');await page.waitForTimeout(250);
   await page.evaluate(()=>document.getElementById('app-startup-loading')?.remove());
   const button=page.locator('#btn-open-ai-calendar-import');await button.click();await page.evaluate(()=>window.seedAiLayout());
   assert.equal(await page.locator('#ai-calendar-result-list > .ai-calendar-review-row').count(),1);
   assert.equal(await page.locator('#ai-calendar-similar-section, #ai-calendar-new-section, .ai-calendar-originals').count(),0,`${width}: no grouped sections or duplicated original panel`);
   assert.equal(await page.locator('#ai-calendar-source').evaluate(el=>el.open),false,`${width}: source/settings collapse when results are ready`);
   const row=page.locator('[data-ai-calendar-row="0"]');
   assert.ok(await row.evaluate(el=>el.classList.contains('ai-calendar-highlight')));
   assert.ok(await row.locator('.ai-calendar-comparison').isVisible());
   assert.equal(await row.locator('.ai-calendar-editor').evaluate(el=>el.open),false);
   await row.locator('.ai-calendar-editor > summary').click();
   const geometry=await page.evaluate(()=>{
    const modal=document.querySelector('#modal-ai-calendar-import .modal-dialog'),rect=modal.getBoundingClientRect();
    const fields=[...modal.querySelectorAll('input:not([type=file]),select')].filter(field=>field.getBoundingClientRect().width>0).map(field=>({width:field.getBoundingClientRect().width,right:field.getBoundingClientRect().right}));
    const key=document.getElementById('btn-ai-calendar-header-key').getBoundingClientRect(),close=document.getElementById('btn-close-ai-calendar-import').getBoundingClientRect();
    return {viewport:innerWidth,left:rect.left,right:rect.right,scrollWidth:modal.scrollWidth,clientWidth:modal.clientWidth,fields,key:{left:key.left,right:key.right,top:key.top,width:key.width},close:{left:close.left,right:close.right,top:close.top}};
   });
   records.push(geometry);assert.ok(geometry.left>=0&&geometry.right<=width+1,`${width}: modal fits`);assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,`${width}: no horizontal overflow`);
   assert.ok(geometry.fields.every(field=>field.width>0&&field.right<=geometry.right+1),`${width}: expanded fields fit`);
   assert.ok(geometry.key.width>0&&geometry.key.left>=(geometry.left+geometry.right)/2&&geometry.key.right<=geometry.close.left+1&&geometry.close.right<=geometry.right,`${width}: AI Key beside close`);
   assert.ok(Math.abs(geometry.key.top-geometry.close.top)<10);
   const fonts=await row.evaluate(el=>({name:getComputedStyle(el.querySelector('.ai-calendar-name')).fontSize,comparison:getComputedStyle(el.querySelector('.ai-calendar-comparison')).fontSize,status:getComputedStyle(el.querySelector('.ai-calendar-status')).fontSize,title:getComputedStyle(el.querySelector('.ai-calendar-title')).fontSize,color:getComputedStyle(el.querySelector('.ai-calendar-status')).color,overflow:el.scrollWidth>el.clientWidth+1}));
   assert.equal(fonts.name,'18px');assert.equal(fonts.comparison,'16px');assert.equal(fonts.status,'13px');assert.equal(fonts.title,'14px');assert.equal(fonts.color,'rgb(185, 28, 28)');assert.equal(fonts.overflow,false);
   await row.locator('.ai-calendar-editor > summary').click();
   await row.locator('.ai-calendar-replace').click();
   assert.ok(await row.locator('.ai-calendar-target').isVisible());
   const targetGeometry=await row.locator('.ai-calendar-target').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:el.getBoundingClientRect().width}));
   assert.ok(targetGeometry.width>0&&targetGeometry.left>=geometry.left&&targetGeometry.right<=geometry.right+1);
   const before=await page.evaluate(()=>window.getAiLayoutDraft());await page.locator('#btn-ai-calendar-header-key').click();assert.ok(await page.locator('#modal-ai-settings').isVisible());await page.locator('#btn-close-ai-settings').click();
   assert.equal(await page.evaluate(()=>window.getAiLayoutDraft()),before);
   await row.locator('.ai-calendar-target').selectOption('two');await row.locator('.ai-calendar-replace').click();
   assert.ok(await page.locator('#modal-ai-calendar-review').isVisible());
   const review=await page.locator('#modal-ai-calendar-review .modal-dialog').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,width:el.clientWidth}));
   assert.ok(review.left>=0&&review.right<=width+1&&review.scroll<=review.width+1);
   assert.match(await page.locator('#ai-calendar-review-original').textContent(),/2026-12-13/);assert.match(await page.locator('#ai-calendar-review-draft').textContent(),/2026-12-15/);
   await page.locator('#btn-cancel-ai-calendar-review').click();
   await row.locator('.ai-calendar-editor > summary').click();await row.locator('.ai-calendar-title').fill('全新活動');
   assert.ok(!(await row.evaluate(el=>el.classList.contains('ai-calendar-highlight'))));assert.ok(!(await row.locator('.ai-calendar-comparison').isVisible()));assert.equal(await row.locator('.ai-calendar-status').textContent(),'新活動');
   assert.equal(await row.locator('.ai-calendar-status').evaluate(el=>getComputedStyle(el).color),'rgb(100, 116, 139)');
   // Four scenarios in the approved reference; same start but differing END is tested separately in DOM/payload suite.
   await page.evaluate(()=>{
    const event=(id,title,date,startTime,endTime)=>({id,title,date,startTime,endTime,updated:'v1',type:'Event',venues:['2F']});
    const draft=(title,date,startTime,endTime)=>({title,date,startTime,endTime,type:'Event',venues:['2F'],include:true,confidence:'high',notes:''});
    aiCalendarFreshEvents=[event('japan','【深度文化】解讀你不知道的日本','2027-01-26','13:00','14:30'),event('coffee','【咖啡品味】手沖咖啡體驗','2027-01-26','19:00','20:30'),event('walk','【城市漫遊】香港建築導賞','2027-01-28','14:00','15:30')];
    aiCalendarRows=[draft('【深度文化】解讀你不知道的日本','2027-01-26','14:00','15:30'),draft('【咖啡品味】手沖咖啡體驗','2027-01-27','19:00','20:30'),draft('【城市漫遊】香港建築導賞','2027-01-28','14:00','15:30'),draft('【生活美學】香水工作坊','2027-01-29','19:00','20:30')];renderAiCalendarResults();
   });
   assert.equal(await page.locator('#ai-calendar-result-list > .ai-calendar-review-row').count(),4);assert.equal(await page.locator('.ai-calendar-highlight').count(),2);
   assert.match(await page.locator('#ai-calendar-dedupe-summary').textContent(),/2 項需核對 · 1 項已存在 · 1 項新增/);
   for(let i=0;i<4;i++){
    const item=page.locator(`[data-ai-calendar-row="${i}"]`);
    const style=await item.evaluate(el=>({background:getComputedStyle(el).backgroundColor,status:getComputedStyle(el.querySelector('.ai-calendar-status')).color,overflow:el.scrollWidth>el.clientWidth+1}));
    assert.equal(style.background,i<2?'rgb(255, 241, 242)':'rgb(255, 255, 255)');assert.equal(style.status,i<2?'rgb(185, 28, 28)':'rgb(100, 116, 139)');assert.equal(style.overflow,false,`${width}: scenario ${i+1} wraps`);
   }
   const exact=page.locator('[data-ai-calendar-row="2"]');assert.match(await exact.locator('.ai-calendar-status').textContent(),/日期時間相同 · 已存在/);assert.ok(await exact.locator('.ai-calendar-skip').isVisible());assert.ok(!(await exact.locator('.ai-calendar-replace').isVisible()));assert.ok(!(await exact.locator('.ai-calendar-add').isVisible()));
   assert.match(await page.locator('[data-ai-calendar-row="0"] .ai-calendar-comparison').textContent(),/原 13:00–14:30 → 新 14:00–15:30/);
   assert.match(await page.locator('[data-ai-calendar-row="1"] .ai-calendar-comparison').textContent(),/原 26\/01\/2027 → 新 27\/01\/2027/);
   if(width===1440){await page.locator('#modal-ai-calendar-import .modal-dialog > .overflow-y-auto').evaluate(el=>{el.scrollTop=0;});await page.locator('#modal-ai-calendar-import .modal-dialog').screenshot({path:'/home/ubuntu/white-club-simple-review-desktop.png'});}
   if(width===375){await page.locator('[data-ai-calendar-row="0"]').scrollIntoViewIfNeeded();await page.locator('#modal-ai-calendar-import .modal-dialog').screenshot({path:'/home/ubuntu/white-club-simple-review-mobile.png'});}
   await page.locator('#btn-close-ai-calendar-import').click();await button.click();assert.equal(await page.evaluate(()=>window.getAiLayoutDraft()),'[]');assert.ok(!(await page.locator('#ai-calendar-results').isVisible()));assert.equal(await page.locator('#ai-calendar-source').evaluate(el=>el.open),true);await page.close();
   console.log(`PASS ${width}px: unified compact list; only changed-date/time rows highlighted; exact/new rows neutral; editor/selector/review fit; no writes`);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);console.log('Five viewport checks passed; zero page errors; zero live API/service requests.');
 }finally{fs.writeFileSync('/tmp/whiteclub-ai-layout.json',JSON.stringify({records,errors,blocked},null,2));await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
