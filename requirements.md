# White Club Schedule 需求

本專案為 https://infoilab.github.io/white-club-schedule/，不是廣告營運 Dashboard，也不是 GitHub Projects。沿用現有 Google Calendar 主日曆、Firebase 指定帳戶登入、員工更表及 Apps Script 資料橋；現有課程命名、排課、類型篩選及直接編輯功能保持不變。

## AI 截圖加行程

- 在右上角提供「AI 截圖」入口，列表、7 日、月曆皆可開啟；更表不顯示。
- 「AI 截圖加行程」視窗右上、關閉按鈕旁提供「AI Key」按鈕，直接開啟現有 API Key／Base URL／模型設定；關閉或儲存設定後保留已上載圖片、月份、選取項目及辨識草稿，處理中沿用忙碌鎖。
- 支援上載／拖放 JPG、PNG、WEBP，或在視窗內 Ctrl+V／Cmd+V 貼上截圖，圖片上限 15 MB。
- 沿用已有的 OpenAI-compatible API Key、Base URL、模型設定。Key 只存目前瀏覽器並傳送至使用者設定的 AI 服務，不寫入 GitHub、Firebase 或日曆。使用者自行配置可讀圖片、支援瀏覽器 CORS 的模型與限額金鑰。
- 支援單張活動海報及月度時間表。清楚的完整日期保留原年月日；僅有日數時用所選月份。不可猜測看不清的時間；缺少結束時間可預填 90 分鐘並標示，無效或跨午夜時段須人工修正。
- 辨識僅產生草稿；結果可逐項核對／修改日期、名稱、開始／結束時間、現有六類型及場地。低信心及不確定提醒不被重複檢查訊息覆蓋。
- 只有使用者按「確認並寫入日曆」才可寫入。正式模式透過現有 sendCalendarWrite 的 create 路徑，使用原登入及更表就緒檢查，不走舊 Google token 或本機 eventsData 寫入。
- 寫入前重新讀取未經快取的公開 Feed。完全相同日期、名稱及開始时间略過；疑似重複預設不選取。檢查範圍為資料橋 Feed 可讀範圍，不能保證跨裝置同時新增的原子防重複。
- 每項獨立建立，最多 60 項。成功、失败／結果不明與略過項目分開顯示；已成功項目不可再次提交。結果不明項目須先查看 Google Calendar，再明確重新允許，絕不自動重試。
- AI 處理／日曆寫入中鎖住草稿與關閉操作，避免換圖／關窗的遲回應覆蓋新草稿。

## 驗證及交付

用完全離線 mock／DOM 測試驗證辨識、確認、授權路徑與部分失敗；不增刪改正式業務日曆／更表作測試。不改 Apps Script 来源／部署、Firebase 規則、原 Vercel 網站或廣告 Dashboard。程式碼保存至該 GitHub repo；GitHub Pages 是否上線須以實際部署與 HTTP 回執確認，不以 push 成功代替。
