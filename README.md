# White Club Schedule — iLab 正式版

正式網址：<https://infoilab.github.io/white-club-schedule/>

本版依使用者於 2026-11-18 確認的方案 A，使用 **community@whiteclub.co** 登入，沿用原 White Club Google Calendar 與 Firebase `whc-web` 員工更表。GitHub `infoilab` 是程式託管帳戶，不代表 Google 主帳戶已改成其他 Gmail。

**這不是獨立測試資料庫。正式啟用後，在 iLab 儲存或刪除活動／更表會修改兩個網站共用的正式資料。** 原 <https://whiteclub-calendar.vercel.app/> 的 HTML、Vercel 專案與第 3 版資料橋保持不變；沒有搬資料、更換日曆、重新合併或初始化正式資料庫。

### 本次驗證範圍

2026-12-04 將本網站類型「未分類」顯示名稱改為 Titanic，使用亮黃色及可讀深色文字；新增／編輯、需處理、列表、7日及月曆一致。保留內部 `Other` 類型鍵與 Google 原有分類／顏色契約，這是網站顯示改名，不是新增 Google 黃色分類。依12:11的最新要求，Titanic是有效分類，不再因Other鍵列入需處理或顯示待確認；只有缺失／未知類型或未指明房間才保留提醒。不批次更改正式活動，亦不更新 Apps Script 第11版、原 White Club Vercel 或附帶的廣告 Dashboard

依12:11截圖，類型tabs移至日期下方、原「需處理／同步」資訊列：桌面左側篩選、右側狀態，手機必要時換行；原頁首篩選列移除。提供「全部」及六種類型，支援多選（聯集）及取消選取；與文字搜尋同時生效。三個活動視圖、全日／跨日活動共用篩選，切換視圖／日期及 Feed 更新不清掉選取，更表不套用。篩選只存目前頁面記憶體，不寫入日曆、更表或 localStorage；頁面重新載入預設顯示全部。`node scripts/test-calendar-type-filter.cjs` 的12組完全離線 DOM／VM檢查涵蓋實際按鈕事件、三視圖、全日／跨日、搜尋、切換及刷新保留、黄色與深色文字、原資料零變更，另確認同步狀態重繪不清掉tabs、Titanic從需處理清單與數字移除並於Feed更新後保持、真正類型／房間問題保留。20項正式前端、payload／快取及分類-only回歸亦通過，未使用正式業務資料作寫入測試

2026-12-03 只調整課堂列的名稱與日期佔位：堂名框取得更多剩餘寬度，長課名可在同一可編輯欄位內自動換行增高，不裁切、縮字或要求左右捲動。日期／星期及時間群組保留完整欄位，640px以上盡量維持同一列；手機保留原有換行。自動堂名、手改堂名及摺疊備註的資料規則不變，不改 Apps Script 第11版、同步或原 White Club 網站。

上一輪新增古文每期由L1重編及同週兩節。2026-12-02 已保存並發布 iLab 第11版資料橋，沿用原 iLab URL；以 `refresh=1` 唯讀確認 `ok:true`、`courseTermNumbering:true` 及其餘八項原有能力後才發布新前端，355項公開活動沒有備註內容、attendees或原始extendedProperties。舊累積場次功能仍相容第10版。保留第 8 版逐堂備註及第 7 版「需處理」直接分類。分類請求須由本次伺服器 Feed 確認 `typeOnly: true`，逐堂備註須確認 `sessionRemarks: true`；命名設定及完整課程命名查詢須確認 `courseNaming: true`，快取不能自行授予新能力。原 White Club 第 3 版及 HTML 保留不變。Firebase 網域、既有更表格式及已發布權限規則亦已核對，沒有修改安全規則。

**使用者於 2026-11-18 17:09 已在自己的瀏覽器確認正式登入／同步正常，實際畫面亦顯示登入後的備註。** 此結果來自使用者實際使用確認，不等於 Sandbox 的 Firebase popup 回呼已通過。沒有使用正式資料做活動／更表增刪測試，也不宣稱 Google 多項寫入已完成端到端驗證。

## 登入與同步

頁首只有「登入與同步」入口。使用已驗證的 community 帳戶一次 Google 登入；活動日曆與員工更表分開顯示狀態，不需要第二次 Google Calendar OAuth 授權。

- 活動唯一主資料是原 Google `primary` 日曆。iLab 使用同一 Apps Script 專案的獨立新版部署；Google Calendar 修改後網站重新整理即可取得，網站儲存後也重新讀取。
- Firebase Auth 負責登入及修改權限，Firestore 只用於既有員工更表／更表時間設定。
- 活動 Feed 每 30 秒讀取（頁面可見時）；資料橋快取 60 秒，手動重新整理或儲存後使用強制重新讀取。
- 備註不出現在公開 Feed。登入後以 Firebase ID token 經驗證的 `get` 讀取，完整顯示在活動卡及編輯表單，只存記憶體；登出／切換身份後清除。
- Firebase 保留 `Auth.Persistence.LOCAL`；同一裝置、瀏覽器及網站 origin 通常保持登入。ID token 約一小時有效，但自動續期，不等於每小時需要人工登入。登出、清除網站儲存、換裝置／瀏覽器／網域、無痕視窗結束或會話被撤銷可能需要再登入。

[Firebase 登入持久化](https://firebase.google.com/docs/auth/web/auth-state-persistence)／[會話期限](https://firebase.google.com/docs/auth/admin/manage-sessions)／[getIdToken](https://firebase.google.com/docs/reference/js/auth.user)，查證日期 2026-11-18。

## 正式資料保護

`ILAB_TEST_MODE = false`、`FORMAL_FEED = true`。原示範資料的 `ilab_test_v1:` localStorage 不讀入、不清除、不上傳；正式命名空間是 `ilab_live_v1:`，正式更表亦不以舊本機快取初始化。

正式登入首次只從伺服器載入既有更表，不 seed／merge／migrate。缺失根文件、格式錯誤、離線快取、權限問題或正在遷移時停用寫入並顯示錯誤；不建立共用資料庫。

原 Firestore schema 為 records，保留既有 `rosterDays`、`settings` 的 `{record: ...}` 格式、根 metadata 及未知欄位。iLab 不讀寫或刪除 `events`、`igPosts`、`migrationBackups` 等集合，也不改 `counts.events`。只在使用者實際修改更表後，以確認過的基準與 transaction 提交更表差異。偵測到其他裝置修改或登入失效時停止寫入並保留草稿；「重新載入更表」是唯讀重載，不合併。

Firebase 已授權 `infoilab.github.io`，原 White Club 網域仍保留；此次沒有新增網域、發布安全規則或放寬權限。

## BOOK 堂及時間表

新增與編輯使用同款表單；單堂日期、星期 chip、開始／結束時間按用戶參考圖排列，手機完整換行。表單提供六個「類型」按鈕（活動、課程、參觀／Booking、通知、其他、Titanic）並固定同一行，桌面字體 14px、手機 12px，長文字可在按鈕內換行但不裁切。未選取為中性白底，選取後才顯示該分類顏色；Titanic 為黃色配深色文字。既有活動會預先選取目前類型，新活動可直接選擇類型並沿用相應顏色。沒有自選主題色彩欄。場地顯示 1S、1B、2/F，支援多選。

「需處理」清單直接提供同款六個分類及「儲存分類」，不用跳 Google Calendar。分類-only 更新只送 `action: update`、`typeOnly: true`、原活動 ID、版本及選取類型；資料橋驗證登入／版本後只 patch `colorId`，保留名稱、日期時間、場地、備註及課程 metadata。成功後更新活動卡、清單與數字；未分類或仍有場地問題的活動繼續保留，場地可按「編輯其他資料」。錯誤時保留選項及錯誤文字，不假稱成功，也不一次更新整個課程。

點擊時間表、月曆、列表或全日活動直接進入編輯，不經中間詳情頁。單堂可切換「多堂系列課程（批次）」；帶入原活動，以自動每週排堂、假期／停課日略過、逐堂名稱／日期時間及加刪堂設定系列。取消不更改資料。正式轉換由資料橋 `convertToSeries` 保留標記原堂的 ID，而非把原 ID 交給日期排序首堂；插入較早日期仍保留原堂名字、日期及備註，其餘堂建立新 ID。舊客戶未提供原堂標記時保留來源作首堂的契約。

堂數列表桌面為藍色編號、堂名、日期／星期、開始／結束時間、摺疊備註及刪除；手機自適應。一般模式從指定堂數接續，例如 CS Course L4、L5。使用者於18:51重新確認：新「古文・重編」每期四堂、每堂兩節，同週兩節教相同內容，下一週才升堂號；第五堂轉下一期並重新L1。開始堂數為期內堂數（1至每期堂數），如Phase1從L4開始，下一堂為Phase2L1。短格式「古文 L1・1期・1節／2節」，兩節各有可改首堂日期，同時按每週／開課間隔推進；首堂日期相差七天或以上會阻止自動排堂，避免當成下一週的一節。同日及第二節較早日期亦可用。假期／停課日跳過整堂所在週，保留同週同L；逐堂仍可手改日期時間及備註。內容堂數4產生8個日曆活動，列表同時顯示內容堂數及節數；最後一期毋須排滿。保留每批最多60個活動的明確上限。舊「古文・接續」保留第10版L17–L20第5期、L21–L24第6期及A/B場日期流；舊已保存課程載入此模式，不自動升級。未保存自動堂名可隨設定更新，已保存或手改名稱保留。

儲存後的課堂名稱全部固定，不因共用名稱、開始堂數、期數、加刪、插入或排序自動改名；Google直接改名採用目前summary。新堂接續完整課程且不重複Phase＋L＋節；加堂／重排前以登入驗證的 `getSeriesNaming` 讀取所有日期的公開命名資料，不讀備註或取得寫入鎖。失敗可重試，取消重開後舊回應不影響新表單。共用名存 `wcSeriesTitle`，明確堂名存 `wcSessionTitle`；`wcSeriesNaming` 保存 `mode/startNo/term/parts`、可選 `lessonsPerTerm` 及明確 `restartPerTerm:true` 白名單。缺少或false重編標記維持舊契約；true須為古文、有每期堂數、期內開始堂數不超出範圍。未知欄位不公開。新重編寫入另須本次Feed確認 `courseTermNumbering:true`，不從快取自授能力。內部 `lessonIdentity.lessonNo` 保留全課程絕對內容序號以分辨不同期的L1，畫面才轉為期內L號；只在已保存重編metadata下把解析到的期內L轉為絕對序號，不重解舊未標記名稱。重排遇範圍外既有相同身份、或每期堂數更改令身份期數不一致時停止，不重建重複活動；直接手改既有活動仍可保存。

命名設定及首堂開課日／預設堂數／開課間隔各自盡量同列，普通模式隱藏古文專用欄。新欄位與六類型按鈕相同字體（桌面 14px、手機 12px），不縮字塞位；手機日期、時間及必要欄位換行，保持完整可讀。新增及整個課程編輯共用同款表單。

新場次另外以 `wcLessonIdentity` 保存 `{lessonNo,term,offering}`，只接受有效整數及三欄白名單；此身份不靠可改名稱或日期排序的 `wcSessionNo` 猜測。公開 Feed／完整課程查詢只傳正規化的小型身份，未知私密欄不公開。重新排堂按原堂號＋場次配對 ID／固定名字／私密備註，B 場早過 A 場亦不會互換日期；原身份期數保持固定。古文「加一堂」加入下一堂內容的所有可選場次，各自接續自己的日期流，使用共用預設時間，不填回已刪去的舊場次；手動改名及日期範圍外身份都納入接續計算。舊已保存課程無法確定／重複身份時停止自動排堂及加堂，保留原資料並提示，不從日曆先後位置估算；仍可直接手改及儲存既有活動。普通單堂明確轉多堂時可建立所選新身份，同時保留原 ID、名字及備註。舊 API 省略身份時保留原活動身份，但新插入場次不可繼承原活動身份。

每堂「備註」預設收起，按開才顯示該堂 textarea；有備註顯示「有」，可收起而不遺失草稿。現有逐堂備註只在展開時以原驗證讀取 API 取得，不增加公開 Feed 的私密內容。未展開、載入失敗或未修改時不提交既有堂的 remark，保留原文；只改一堂不覆蓋兄弟活動，明確清空才清除該堂。新加堂預設空白，不暗中複製其他堂的私密備註。共用備註只有真的修改才套用到所有堂；已另外修改的逐堂備註優先。新增、轉多堂、加刪、重新排堂及儲存重開均保留逐堂資料。新版操作須確認本次 Feed 的 `sessionRemarks: true`，避免把新欄位交給未更新資料橋。

場地欄按同時活動最大數量預留空間，每條 lane 220px；每張有時間的活動卡只佔自身一條正常 lane，不撐滿整個場地欄。12:00 有兩場不會令 14:00 單場拉闊；較早時段有四場亦不會把稍後兩場分散到整個寬欄。實際卡片與內容量度使用同一寬度，活動名稱、全部場地及多行備註完整顯示，時間格按內容加高。所有日期與場地共用同一分鐘位置映射，真實日期時間不改。相鄰活動不遮蓋，同時活動分欄。頂部活動類型／本機同步停用圖例整行已移除。

## 資料橋部署與回退

現有 Apps Script 專案保留。原 White Club 第 3 版部署及原 URL 不更新；iLab 使用獨立部署：

<https://script.google.com/macros/s/AKfycbz71B1TpoHOZXEqw55g_cL9pwiBi68fi4cUpl1jR_gUwV37pp1-8iG8FDzmbpq8B7Sm/exec>

功能版本 `2026-11-18-ilab-v1`，回報 `sessionTitles`、`convertToSeries`、`saveSeries`、`privateRemarks` 能力。新舊部署快取分開，避免舊 Feed 覆寫新能力欄位；新版操作後清除兩站快取索引，資料仍共用原日曆。原 `CONFIG` 類型／場地／時間範圍、登入驗證及允許帳戶完整保留。

Google Calendar 多項 insert／patch／remove 並非原子 transaction；系列寫入預先驗證及遇到失敗盡力回復，但不能保證跨 Google 日曆直接修改或舊站同時寫入時完全原子。出現未能回復的錯誤請檢查 Google 日曆，不要反覆盲目提交。

啟用前最後測試版 commit 是 `51c48f96f4eca9f0e0c3ffc67ef7b2c30c737062`，Git 歷史保留。回退應以新 commit 還原該版，不 force-push；還原程式不會撤銷已發生的正式資料編輯。原線上第 3 版源碼另存 `apps-script/archive/Code.whiteclub-v3.before-2026-11-18.gs`，不是先前較舊救回版。

## 程式與檢查

`index.html` 是單檔 HTML／CSS／JavaScript，無建置步驟，不另建 test.html；需 Tailwind、Lucide、Firebase compat SDK 網上靜態程式庫。`apps-script/Code.gs` 為實際新版資料橋。`CLAUDE.md`、舊使用指南保留供維護，正式安全分支以本文件與最新版源碼為準。`mock-feed.json` 不是正式資料備份。

完全離線的檢查，不會呼叫真實 Google／Firebase：

```bash
node scripts/test-production-bridge.cjs
node scripts/test-production-frontend.cjs
node scripts/test-production-contract.cjs
node scripts/test-lesson-fields.cjs
node scripts/test-type-only.cjs
node scripts/test-course-naming.cjs
```

測試涵蓋現有 API 相容、驗證拒絕、原 ID、類型／場地／備註保留、堂名、前後端轉換 payload、快取隔離、純載入零寫入、更表-only 寫入、未知欄位保留、其他裝置衝突及登出期間回應失效。另有攔截網路的 Chromium 功能／排版回歸。離線 mock 測試不等於真正 Google 多項寫入已端到端驗證；此次不使用正式業務資料做增刪測試。

第 9 版新增 265 個命名後端檢查、11 個命名 UI 場景及 1440／730／640／375／320px 的同列、字體及零溢出版面檢查；補充原 ID 插入、單堂重開前綴、古文單節推斷、範圍外堂號、讀取失敗及取消後回應。`scripts/test-course-naming-ui.cjs` 使用既有完全網路攔截的 `white-club-ui-tests` harness（本機 vendor 檔及 Playwright），可用 `WHITECLUB_UI_HARNESS` 指定其目錄；該測試不能不加攔截就改成正式域名。

第 10 版命名／獨立場次身份後端擴展至367個檢查，另保留67個正式資料橋、58個逐堂名稱／備註及20個正式前端安全檢查。19個古文場次 UI 場景、11個一般／舊格式場景與730／640／375／320px 場次排版通過，包括 B 場較早不互換原 ID、手改名稱後接續、刪去 B 後加整堂、完整課程範圍外身份、普通單堂轉新場次、未知舊身份停止自動操作及零正式服務請求。新 `scripts/test-course-offerings-ui.cjs` 使用同款完全網路攔截 harness；可設定 `WHITECLUB_UI_HARNESS`，`--flows-only` 跳過未變的版面重測。

第11版原始碼命名後端396個、正式資料橋67個、正式前端安全20個及payload／快取契約檢查通過；9個每期重編UI場景與純白名單／身份／私密資料／新能力閘、730／375／320px新模式排版、19個舊累積場次及11個一般／舊格式場景通過。新 `scripts/test-course-term-ui.cjs` 及全部UI回歸使用完全網路攔截 `.invalid` harness，零正式服務寫入；不把本機mock結果稱為真實日曆增刪端到端驗證。

2026-12-03 框框修正另以 `node scripts/test-course-row-layout-ui.cjs`（同款 `WHITECLUB_UI_HARNESS`）確認1440／753／730／640／375／320px，共49組名稱／日期／全日／備註／resize狀態幾何記錄通過。180字自動堂名及198字手改中英、無空格英文均不裁切，保留200字輸入限制；完整本地日期及選擇器有足夠佔位。一次隔離儲存、reload及原ID重開保留完整堂名、日期時間及逐堂備註。11個一般／舊格式及9個古文重編既有流程、20個正式前端安全與payload／快取契約通過。全部為攔截網路的.invalid mock，沒有正式同步寫入測試或日曆增刪；本次不更新資料橋。
