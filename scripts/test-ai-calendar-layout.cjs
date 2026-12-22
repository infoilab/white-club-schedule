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
   const page=await browser.newPage({viewport:{width,height:900}});page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',route=>{
    const url=route.request().url();
    if(url==='https://whiteclub-layout.invalid/')return route.fulfill({contentType:'text/html',body:fixture});
    if(url.includes('cdn.tailwindcss.com/3.4.17'))return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(harness,'vendor/tailwind-3.4.17.js'))});
    if(url.includes('white%20club')||url.includes('white club'))return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(root,'white club 深 pink@1200x.png'))});
    blocked.push(url);return route.abort();
   });
   await page.goto('https://whiteclub-layout.invalid/');await page.waitForTimeout(250);
   await page.evaluate(()=>document.getElementById('app-startup-loading')?.remove());
   const button=page.locator('#btn-open-ai-calendar-import');await button.click();await page.evaluate(()=>window.seedAiLayout());await page.waitForTimeout(100);
   const geometry=await page.evaluate(()=>{
    const modal=document.querySelector('#modal-ai-calendar-import .modal-dialog');
    const rect=modal.getBoundingClientRect(),button=document.getElementById('btn-open-ai-calendar-import').getBoundingClientRect();
    const fields=[...modal.querySelectorAll('input:not([type=file]),select')].filter(field=>field.getBoundingClientRect().width>0).map(field=>({label:field.getAttribute('aria-label')||field.id,width:field.getBoundingClientRect().width,right:field.getBoundingClientRect().right}));
    const key=document.getElementById('btn-ai-calendar-header-key').getBoundingClientRect(),close=document.getElementById('btn-close-ai-calendar-import').getBoundingClientRect();
    return {viewport:innerWidth,left:rect.left,right:rect.right,scrollWidth:modal.scrollWidth,clientWidth:modal.clientWidth,buttonRight:button.right,fields,key:{left:key.left,right:key.right,top:key.top,width:key.width},close:{left:close.left,right:close.right,top:close.top}};
   });
   records.push(geometry);assert.ok(geometry.left>=0&&geometry.right<=width+1,`${width}: modal fits viewport`);assert.ok(geometry.scrollWidth<=geometry.clientWidth+1,`${width}: no modal horizontal overflow`);
   assert.ok(geometry.buttonRight<=width+1,`${width}: top AI button visible within viewport`);
   assert.ok(geometry.fields.every(field=>field.width>0&&field.right<=geometry.right+1),`${width}: all editable fields fit`);
   assert.ok(geometry.key.width>0&&geometry.key.left>=(geometry.left+geometry.right)/2&&geometry.key.right<=geometry.close.left+1&&geometry.close.right<=geometry.right,`${width}: AI Key beside close at modal top right`);
   assert.ok(Math.abs(geometry.key.top-geometry.close.top)<10,`${width}: AI Key and close share the header row`);
   const warning=await page.evaluate(()=>{
    const heading=document.querySelector('#ai-calendar-similar-section .ai-calendar-section-heading');
    const originals=document.querySelector('.ai-calendar-originals'),originalHeading=originals.querySelector('.ai-calendar-original-heading'),status=document.querySelector('.ai-calendar-status');
    const style=el=>{const css=getComputedStyle(el);return {fontSize:parseFloat(css.fontSize),color:css.color,background:css.backgroundColor,borderLeft:parseFloat(css.borderLeftWidth),weight:parseInt(css.fontWeight,10)};};
    return {heading:style(heading),originals:style(originals),originalHeading:style(originalHeading),status:style(status),title:style(document.querySelector('.ai-calendar-title')),button:style(document.querySelector('.ai-calendar-replace')),overflow:originals.scrollWidth>originals.clientWidth+1};
   });
   assert.equal(warning.heading.fontSize,18,`${width}: enlarged section heading`);assert.equal(warning.heading.color,'rgb(185, 28, 28)',`${width}: nonempty similar heading is red`);
   assert.equal(warning.status.fontSize,14,`${width}: readable status`);assert.equal(warning.status.color,'rgb(185, 28, 28)',`${width}: possible match status is red`);
   assert.equal(warning.originals.fontSize,16,`${width}: enlarged original event details`);assert.equal(warning.originals.background,'rgb(254, 242, 242)',`${width}: pale-red comparison panel`);assert.equal(warning.originals.borderLeft,5);
   assert.equal(warning.originalHeading.fontSize,17);assert.equal(warning.originalHeading.color,'rgb(185, 28, 28)');assert.ok(warning.originalHeading.weight>=800);
   assert.equal(warning.title.fontSize,14);assert.equal(warning.button.fontSize,14);assert.equal(warning.overflow,false,`${width}: comparison details wrap without overflow`);
   if(width===1440||width===375){
    await page.locator('#modal-ai-calendar-import .modal-dialog > .overflow-y-auto').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await page.locator('.ai-calendar-originals').scrollIntoViewIfNeeded();
    await page.screenshot({path:`/tmp/whiteclub-ai-${width}.png`});
   }
   assert.equal(await page.locator('.ai-calendar-operation').count(),0,`${width}: no operation dropdown`);
   await page.locator('.ai-calendar-replace').click();
   assert.ok(await page.locator('.ai-calendar-target').isVisible(),`${width}: explicit original-event selector visible`);
   const targetGeometry=await page.locator('.ai-calendar-target').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,width:el.getBoundingClientRect().width}));
   assert.ok(targetGeometry.width>0&&targetGeometry.left>=geometry.left&&targetGeometry.right<=geometry.right+1,`${width}: original-event selector fits`);
   const before=await page.evaluate(()=>window.getAiLayoutDraft());await page.locator('#btn-ai-calendar-header-key').click();assert.ok(await page.locator('#modal-ai-settings').isVisible());
   assert.equal(await page.locator('#modal-ai-settings').evaluate(el=>getComputedStyle(el).zIndex),'150');await page.locator('#btn-close-ai-settings').click();
   assert.ok(await page.locator('#modal-ai-calendar-import').isVisible());assert.equal(await page.evaluate(()=>window.getAiLayoutDraft()),before);
   assert.equal(await page.locator('#ai-calendar-new-count').textContent(),'0');
   assert.equal(await page.locator('#ai-calendar-similar-count').textContent(),'1');
   assert.ok(await page.locator('.ai-calendar-originals').isVisible(),`${width}: original comparison is visible`);
   await page.locator('.ai-calendar-target').selectOption('two');await page.locator('.ai-calendar-replace').click();
   assert.ok(await page.locator('#modal-ai-calendar-review').isVisible(),`${width}: replacement asks for review before write`);
   const review=await page.locator('#modal-ai-calendar-review .modal-dialog').evaluate(el=>({left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right,scroll:el.scrollWidth,width:el.clientWidth}));
   assert.ok(review.left>=0&&review.right<=width+1&&review.scroll<=review.width+1,`${width}: review comparison fits without horizontal scrolling`);
   assert.match(await page.locator('#ai-calendar-review-original').textContent(),/2026-12-13/);assert.match(await page.locator('#ai-calendar-review-draft').textContent(),/2026-12-15/);
   await page.locator('#btn-cancel-ai-calendar-review').click();assert.ok(!(await page.locator('#modal-ai-calendar-review').isVisible()));
   await page.locator('.ai-calendar-title').fill('全新活動');
   assert.equal(await page.locator('#ai-calendar-similar-count').textContent(),'0');assert.ok(await page.locator('#ai-calendar-similar-empty').isVisible());assert.ok(!(await page.locator('.ai-calendar-originals').isVisible()));
   assert.equal(await page.locator('#ai-calendar-similar-section .ai-calendar-section-heading').evaluate(el=>getComputedStyle(el).color),'rgb(30, 41, 59)',`${width}: empty similar section returns to neutral`);
   assert.equal(await page.locator('.ai-calendar-status').evaluate(el=>getComputedStyle(el).color),'rgb(4, 120, 87)',`${width}: nonmatching row keeps green status`);
   await page.locator('#btn-close-ai-calendar-import').click();assert.ok(await page.locator('#modal-ai-calendar-import').evaluate(el=>el.classList.contains('hidden')));
   await button.click();assert.equal(await page.evaluate(()=>window.getAiLayoutDraft()),'[]');assert.ok(!(await page.locator('#ai-calendar-results').isVisible()));await page.close();
   console.log(`PASS ${width}px: AI Key preserves draft; screenshot close/reopen resets draft; modal and fields fit`);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);console.log('Five viewport checks passed; zero page errors; zero live API/service requests.');
 }finally{fs.writeFileSync('/tmp/whiteclub-ai-layout.json',JSON.stringify({records,errors,blocked},null,2));await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
