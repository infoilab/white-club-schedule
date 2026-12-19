# White Club Schedule 架構

網站保持 index.html 的既有單檔 HTML／Tailwind／JavaScript 架構及 White Club 玫瑰色視覺。AI 工具沿用翡翠綠入口與分步核對視窗；不引入 framework、資料庫或第二個同步系統。

活動主資料為 Google primary 日曆，公开讀取由現有 Apps Script Feed 提供，新增／修改由 sendCalendarWrite 經 Firebase ID token 授權送至同一橋接器。Firebase Firestore 僅保存員工更表及既有設定。正式 flags、原日曆與部署 URL 不更改。

AI 截圖草稿僅在頁面記憶體保存。圖片與 prompt 透過瀏覽器送至使用者現有 OpenAI-compatible API endpoint；Key 沿用本機 appStorage，不新增共享 Key 或後端 secret。這是使用者自帶限額 Key 的靜態 GitHub Pages 架構，非隱藏 server secret 模式。

匯入沿用現有辨識／結果編輯，新增圖片處理序號與忙碌鎖；正式確認前獨立取得 no-store、refresh=1 的公開 Feed snapshot，避免原輪詢佇列提前返回導致假檢查完成。每項單獨 create 或按使用者明確選取原 ID 作 update，使用現有 types／venues 白名單。已確認成功以伺服器回傳活動更新本次重複檢查集合，成功狀態保留於草稿。網路錯誤或登入在途改變的未知結果不自動重送；使用者核對日曆後才可手動解鎖。讀取或寫入不明不能回報成功。

既有非 Feed 本機／舊 Google token 路徑保留相容；正式模式絕不進入它。所有新增測試放於 scripts，外部 jsdom harness 使用 .invalid origin 並阻擋真正 SDK、HTTP、Firebase 與 Google。

Titanic 自動付款預約沿用原 Feed，前端 getTypeStyle 精確識別自動預約標題並接入現有 Other／Titanic 類型外觀及篩選，其他 Visit／Reservation 不變。原 Feed 的未知 endTime 會被 7 日時間軸排除；按用戶最新 30–45 分鐘指示，以 45 分鐘作 Titanic 缺失結束時間的顯示預設，正常明確 endTime 保持權威。所有視圖沿用共享時間處理，不寫回 Google、不改原始 Feed 或寄信狀態；原 Calendar 資料、Apps Script 部署、Firebase 權限及輪詢頻率保持不變。新增離線實際 DOM／函式回歸，並以指定 GitHub Pages 的真實職員登入畫面完成驗收。

AI 截圖同月同名檢查沿用共享 Feed 及 NFKC 名稱正規化，不將同名直接視為同一活動。新增／更新由使用者明確選擇；update-time 保留原 title/type/venues 並傳 preserveTypes，replace 只傳新草稿指定欄位。更新經原 sendCalendarWrite 的 update 契約與 expectedUpdated 保護，所有選取目標先驗證再開始寫入。日曆資料橋 source、部署、Firebase、Titanic 與廣告 Dashboard 不改。

AI 呼叫共用 normalizeAiChatUrl/requestAiChat/extractAiTextContent，逾時涵蓋 headers 與 body，HTTP error 只顯示已遮蔽的 JSON 摘要；文字／隨機 Canvas vision probe 分開測試，零 Calendar 寫入。原生 Gemini/Anthropic/Responses 不假裝相容；不搬遷 Key 或建立代理。

2026-12-19 精簡流程：辨識成功後自動取得 fresh Feed，名稱 NFKC／有限編輯距離比對，但有不同明確堂號／期數不判作 OCR 同名。單項 replace button 對唯一候選直接調用 importAiCalendarToFeed(row)，僅該 row update；多候選才展開選單。批次新增與单項更新各自保留原資料橋／登入／版本檢查，單項完成不清其他草稿，已取代目標不可在同草稿重用。讀取失敗由原辨識按鈕只重讀 Feed。
