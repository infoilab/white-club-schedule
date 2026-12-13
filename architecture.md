# White Club Schedule 架構

網站保持 index.html 的既有單檔 HTML／Tailwind／JavaScript 架構及 White Club 玫瑰色視覺。AI 工具沿用翡翠綠入口與分步核對視窗；不引入 framework、資料庫或第二個同步系統。

活動主資料為 Google primary 日曆，公开讀取由現有 Apps Script Feed 提供，新增／修改由 sendCalendarWrite 經 Firebase ID token 授權送至同一橋接器。Firebase Firestore 僅保存員工更表及既有設定。正式 flags、原日曆與部署 URL 不更改。

AI 截圖草稿僅在頁面記憶體保存。圖片與 prompt 透過瀏覽器送至使用者現有 OpenAI-compatible API endpoint；Key 沿用本機 appStorage，不新增共享 Key 或後端 secret。這是使用者自帶限額 Key 的靜態 GitHub Pages 架構，非隱藏 server secret 模式。

匯入沿用現有辨識／結果編輯，新增圖片處理序號與忙碌鎖；正式確認前獨立取得 no-store、refresh=1 的公開 Feed snapshot，避免原輪詢佇列提前返回導致假檢查完成。每項單獨 create，使用現有 types／venues 白名單。已確認成功以伺服器回傳活動更新本次重複檢查集合，成功狀態保留於草稿。網路錯誤或登入在途改變的未知結果不自動重送；使用者核對日曆後才可手動解鎖。讀取或寫入不明不能回報成功。

既有非 Feed 本機／舊 Google token 路徑保留相容；正式模式絕不進入它。所有新增測試放於 scripts，外部 jsdom harness 使用 .invalid origin 並阻擋真正 SDK、HTTP、Firebase 與 Google。
