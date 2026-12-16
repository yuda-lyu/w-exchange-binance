# 規則帳本:範例腳本、SDK 升版相容與測試分層

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

## R-EXAMPLE 範例腳本之成交配對

**規則**:`g_contract_listOrdersHistory.mjs` 以成交(`accountTradeList`)之 `orderId` 配對歷史訂單:普通單用其 `orderId`;algo 單(止盈止損)之 `orderId` 欄為 `algoId`(另一號段),觸發後成交之 `orderId` 為其 `actualOrderId`(未觸發為空),故 algo 單以 `actualOrderId` 配對,`algoId` 不得當 `orderId` 用.只認 `clientOrderId` 為 `tdid-` 起首之訂單.

**盤點指令**:`git grep -n "actualOrderId" -- g_*.mjs src`.

**測試**:`test/api-binaFakeExampleHistory.test.mjs`(以子行程實跑該腳本,cwd 為 `test/_tmp/exampleHistory/` 內只含假金鑰之 `settings.json`,掛網路守門:觸發後成交計入 tdid、與手動單同號之 `algoId` 不誤配、總淨損益).

## R-SDK SDK 升版相容

**規則**:`@binance/spot`、`@binance/derivatives-trading-usds-futures`、`@binance/common` 跨版升級後,以下六點須成立,且由測試而非人工判定:①`src/` 內全部 `client.restAPI.<方法>(` 站點於已安裝版本皆存在;②站點無一於已安裝版本標 `@deprecated`(現貨 OCO 用 `orderListOco`,不用已棄用之 `orderOco`;WebSocket API 之 `orderListPlace` 本套件不使用);③合約 `allOrders` 之 `symbol` 自 derivatives 38.0.3 起 SDK 不再檢查必填,由 `getBinaClient` 入口保證非空,每次請求皆帶;④回應只依各站所需欄位判定,對未見過之列舉值(如 `CANCEL_ONLY`)與 `null` 欄位不拋錯、不判確定未執行,成交明細之 `commissionAsset` 為 `null` 時回 `''`;⑤`@binance/common` 2.5.2 之 `NetworkError` 多帶 `transportCode`,分類不變(未知、`source:network`),`transportCode` 刻意不用於判定(單憑傳輸層代碼不足以斷定請求未到達交易所);⑥現貨三個下單請求(`newOrder`、`orderListOco`、`orderListOtoco`)送出之參數集與值固定,SDK 升版不得增減或改寫任何一項(含不得多帶 `aboveIcebergQty`、`belowIcebergQty`、`strategyId` 等選填參數).

**理由**:SDK 之列舉皆為純常數(`ExchangeInfoSymbolStatusEnum` 等),不做執行期驗證,新增列舉值不會使 SDK 拋錯,風險在本套件自己之判定;`symbolStatus` 在 spot 為市場資料端點之請求參數,本套件不呼叫;`executionReport.N` 屬 WebSocket 使用者資料串流,本套件不訂閱.故以假伺服器驗「新值或空值出現在本套件讀取之回應」之情形.

**盤點指令**:

```
git grep -n "restAPI\." -- src                      # 站點全集(測試以同一正則掃描)
git grep -n "orderOco(\|orderListPlace(\|getIncomeHistory(" -- src   # 應無
git grep -in "websocket\|websocketAPI\|websocketStreams" -- src      # 應無(本套件只用 REST)
npm ls @binance/common                              # 各 SDK 實際載入之版本(可能巢狀不同版)
```

**升版比對作法**(不入包):`npm pack <套件>@<舊版> --pack-destination ./tmp/<夾>` 後 `tar --force-local -xzf` 解到空夾,以 `diff` 比新舊 `dist/index.mjs`(執行碼差異遠小於型別檔),再比本套件站點之 `XxxRequest`、`XxxResponse` 介面本體.三個陷阱:①舊版之基準是**升版前實際載入者**,先以 `npm ls @binance/common` 查有無巢狀副本;②`index.d.ts` 內 REST 與 WebSocket 同名型別以 `$1` 之類後綴區分,須由 `restAPI` 類別之方法簽章反查型別名(含後綴),不可直接以方法名拼型別名;③型別沒變不等於行為沒變,另以新舊兩棵相依樹各跑同一批假伺服器情境,比對送出之請求(含標頭)與回傳、錯誤,比對工具先以「多一個請求、少一個情境、改一個數字」驗過.

**對拍工具**(入包,`test/tools/sdkTreeDiff/`,輸出一律寫 `./tmp/<案名>/`;工具自身由 `test/api-binaFakeSdkTreeDiff.test.mjs` 於全套內守):
1. 升版**前**於本套件根執行 `node test/tools/sdkTreeDiff/mkTree.mjs tmp/<案名>/old`,把目前之 `node_modules`、`src`、`test/tools`、測試檔複製成獨立舊樹(真實複製,不建目錄連結;目的夾須在 `./tmp/` 下且為空);升版後再執行一次得 `tmp/<案名>/new`.建樹後確認其回報之三個 SDK 版本、`nestedCommon` 與預期相同.
2. 各於該樹之根(工作目錄)執行 `node test/tools/sdkTreeDiff/runScenarios.mjs <標籤> <輸出.json>`,每樹跑兩次(56 個情境、170 個請求:現貨市價與限價、合約下單與保護單、查詢、列舉、取消、殘單,各含成功、拒絕、重置、5xx、429、418、非 JSON、超出安全整數、未見過之欄位,及 R-ORDERPARAM 之無請求拒收;皆經本機假伺服器,記錄含標頭原序列之請求與回應、函數之回傳或錯誤).
3. `node test/tools/sdkTreeDiff/cmpRuns.mjs --selfcheck <輸出.json>` 須 21/21 通過(植入少一個請求、少一個情境、多一個請求、改查詢數字、改標頭、改回傳數字、改回應數字、換次序、改套件名、簽章核對失敗、少一個標頭、改狀態碼、自產單號之隨機碼長度變動、單號前綴變動、`rt-<pid>-` 之其後字樣變動,皆須判為不同;自產單號之隨機碼、`tdid-res-<毫秒>_` 之毫秒、`rt-<pid>-` 之 pid 不同,須判為相同;單純多一個請求須歸為「僅請求數不同」,同一情境多一個請求且另一請求之內容被改須歸為「內容不同」);**同樹兩次互比須 0 差**(校準時間造成之雜訊)才採信**新舊互比**之結果(`cmpRuns.mjs <A.json> <B.json>`,差異時離開碼 1).
4. 正規化只有:毫秒時間與 ISO 時間字串(依執行時刻而變)、query 之 `timestamp` 與 `signature` 值(簽章另以假密鑰重算,`sigOk` 不符即為差異)、user-agent 之 SDK 版號(各側版號另列)、本套件自產之委託單號 `me-<毫秒>-<8 碼>` 之隨機 8 碼(`opBinaContractMarketEntry` 以 `genID(8)` 產生)、測試自身組之編號 `tdid-res-<毫秒>_…` 之毫秒(毫秒後緊接底線亦遮,判界為「前後非數字」)與 `rt-<pid>-…` 之 pid(整檔對拍時同樹互比即出現,故只遮此些形狀,前綴、碼長、字元集、其後字樣不符者仍逐字比);套件名與其餘標頭、標頭次序皆逐字比.不偵測毫秒時間與 `timestamp` 之具體數值.
5. 測試檔之請求另可比(整套或指定檔):於各樹之根(工作目錄)以 `node test/tools/sdkTreeDiff/runSuite.mjs <輸出.jsonl> [測試檔…]` 預載錄製鉤子跑 mocha(未指定測試檔則跑全部 `test/*.test.mjs`),記錄假伺服器收到之請求與回應,再 `node test/tools/sdkTreeDiff/cmpRuns.mjs --suite <A.jsonl> <B.jsonl>`(以假伺服器情境編號分組;差異時離開碼 1);同樣先以同樹兩次互比校準,全套比對須注意測試自身之時序與亂數雜訊(第 4 點之遮蔽只涵蓋已知形狀,新出現者逐項判讀後才擴充,不整批放寬).

**2026-12-16 升級至 spot 35.0.3、derivatives 39.0.9、common 2.5.8 之逐項結果**(主控升 lock;升版前實際載入 35.0.2、39.0.8、共用之 common 2.5.7,無巢狀副本;升版後 `npm ls` 同為單一份 common 2.5.8;`npm i` 只變此三套件;`package.json` 宣告維持 `^` 形式):

| 變更 | 本套件 | 處置 |
|---|---|---|
| common 2.5.8 | 新舊發布包 `diff -rq`:只有 `package.json` 不同,且只差版本號;`dist/` 逐位相同 | 無 |
| spot 35.0.3、derivatives 39.0.9 | 新舊發布包逐檔比對:`dist/index.mjs`、`index.js` 只差第 6 行 `var version`;sourcemap 與 `package.json` 隨之(`package.json` 另只差 common 釘版 2.5.7 → 2.5.8);型別檔、README 完全相同 | 無 |
| user-agent 標頭 | 隨 SDK 版本而變 | 無 |

新舊相依樹之對拍(上列〈對拍工具〉)本次**省略**:三件之執行碼除版本字串外逐位相同,對拍只能得到 user-agent 之差異(比對以 `npm pack` 新舊兩版解開後 `diff -rq` 與逐檔 `diff`).全套 502 passing、18 pending(需連外之 Demo 案)、0 failing.`src/` 未改.

**2026-12-12 升級至 spot 35.0.2、derivatives 39.0.8、common 2.5.7 之逐項結果**(升版前實際載入:spot 35.0.1、derivatives 39.0.7,兩者共用根目錄之 common 2.5.6,無巢狀副本;升版後 `npm ls` 同為單一份 common 2.5.7;`npm i` 只變此三套件,axios 1.22.0、ws 8.21.0、json-with-bigint 3.5.8 未動;`package.json` 宣告維持 `^` 形式):

| 變更 | 本套件 | 處置 |
|---|---|---|
| common 2.5.7 重寫 `WebsocketCommon`、`WebsocketAPIBase`、`WebsocketStreamsBase` 之連線生命週期(`disconnect()` 停止重連與更新中之連線、`disconnect()` 後 `connect()` 立即拒絕、更新連線之競態、新增 `abortConnect`、`stopReconnections` 等) | 未用到(無 WebSocket);`dist/index.mjs` 第 1～1026 行(簽章 `RequestSigner`、`buildQueryString`、`normalizeScientificNumbers`、`httpRequestFunction`、`sendRequest`、錯誤類別、設定類別)新舊逐位相同,其後之差異全在上列三個 WebSocket 類別 | 無 |
| spot 35.0.2 之變更紀錄只寫「Resolve security vulnerabilities」 | 新舊發布包逐檔比對:`dist/index.mjs`、`index.js` 只差版本字串;`index.d.ts`、`index.d.mts`、`chunk.mjs`、README 完全相同;`package.json` 只差版本與 common 釘版(2.5.6 → 2.5.7);sourcemap 只差內嵌之 `package.json`;相依範圍(axios `^1.7.4`、ws `^8.17.1`、`@types/ws`)與舊版相同,無 `overrides`.故發布包內查無獨立之安全修正碼,所指之修正不在發布包內(推定屬上游之開發相依,發布包無從證實);本套件所得之變化只隨 common 2.5.7 | 無 |
| derivatives 39.0.8 | 執行碼只差版本字串;其餘為註解(台灣股市交易時段、User Data Streams 參照)、型別 `TradingScheduleResponseMarketSchedules.TW_EQUITY?`(選填)之新增與 common 釘版 2.5.7;本套件不呼叫 `tradingSchedule`,站點之請求與回應型別無差異 | 無 |
| user-agent 標頭 | 含 `@binance/<套件>/<版>`,隨 SDK 版本而變(新舊樹對拍之唯一標頭差異) | 無 |

新舊兩棵相依樹各跑 56 個情境(170 個請求,含 `api-binaFakeOrderParams` 對應之下單參數情境與既有之各下單情境):請求(含標頭原序列)、回應、回傳與錯誤 0 差,161 筆簽署請求之簽章以假密鑰重算全符;比對器自檢 21/21,同樹兩次互比 0 差.整套(`runSuite.mjs`,各樹 2496 組假伺服器情境、約 2 萬個請求)三種配對(舊 vs 新 ×2、新 vs 新)之**內容差異皆為 0**;僅請求數不同者全為唯讀輪詢(`GET /fapi/v1/order`、`GET /fapi/v1/algoOrder`)之多出,次數隨負載而變——同樹兩次互比即有 346 組,舊 vs 新為 72 組與 350 組,故與升版無關;整套錄製中唯一一筆簽章不符為 `api-binaFakeClient` §5.1 以 `apiSecret: 'x'` 建客戶端之測試案,舊新樹同位置出現.R-SDK 六點由 `test/api-binaFakeSdkCompat.test.mjs` 成立.`src/` 未改.

**2026-12-08 升級至 spot 35.0.1、derivatives 39.0.7、common 2.5.6 之逐項結果**(升版前實際載入:spot 34.1.1、derivatives 39.0.5,兩者各巢狀 common 2.5.4):

| 變更 | 本套件 | 處置 |
|---|---|---|
| spot 35.0.0 REST `orderListOco()` 之 `aboveIcebergQty`、`belowIcebergQty` 由 int64 改 float | 用到該方法,不傳此二參數 | 補測試鎖住三個現貨下單請求之參數集與值(⑥) |
| spot 35.0.0 WebSocket API `orderListPlaceOco()` 同上 | 未用到(無 WebSocket) | 無 |
| spot 35.0.0 `orderListPlace()` 標 deprecated | 未用到 | 無 |
| spot 35.0.0 `deleteOpenOrders()`、`newOrder()`、`sorOrder()` 等回應增欄 | 只用到 `newOrder`(回應 +15 選填欄);成功判定只看各站所需欄位 | 補測試:新欄位(含超出安全整數之 int64、零成交帶 `expiryReason`)不影響判定、原樣帶出 |
| spot 35.0.1、derivatives 39.0.7 只升 common | 用到 | 無 |
| common 2.5.5 增股票選擇權(`STOCK_OPTIONS_*`)之網址常數,2.5.6 於 WebSocket 類別掛 `error` 監聽(上游修連線失敗時之未處理事件) | 未用到(無 WebSocket;REST 請求路徑之執行碼未變) | 無 |
| 合約 `NewAlgoOrderTimeInForceEnum` 之 WebSocket 版增 `GTX`、`GTD` | 未用到;REST 版型別未變 | 無 |

本套件呼叫之 REST 方法中,參數或回應型別有變者只有 spot `newOrder` 與 `orderListOco`;合約全部站點未變.`src/` 未改.

**2026-11-09 升級至 spot 34.0.5、derivatives 39.0.2、common 2.5.2 之逐項結果**:

| 破壞性變更 | 本套件 | 處置 |
|---|---|---|
| derivatives 39.0.0 移除 `getIncomeHistory()` 之 `page` | 未用到(無 `getIncomeHistory` 站點) | 無 |
| derivatives 38.0.3 `allOrders().symbol` 改選填 | 用到(History);入口已保證 symbol | 補測試鎖住「每次請求皆帶 symbol、空 symbol 請求 0 次」 |
| spot 33.0.0 改 `referencePrice()` 回應(34.0.0 已還原) | 未用到 | 無 |
| spot `executionReport.N` 改 nullable | 未用到(無 WebSocket);REST 類比為成交明細 `commissionAsset` | 合約成交明細 `null` 正規化為 `''` |
| spot `orderOco()`、`orderListPlace()` 標 deprecated | 未用到(用 `orderListOco`、`orderListOtoco`,皆非棄用) | 補測試鎖住「站點無棄用方法」 |
| spot 32.0.x 移除 `NON_REPRESENTABLE`、`END_OF_DAY` 列舉值 | 未用到(src、test 無此字串) | 無 |
| spot 34.0.5 `symbolStatus` 增 `CANCEL_ONLY` | 未用到(請求參數);商品資訊 `status` 原樣回傳 | 補測試 |
| common 2.5.2 `NetworkError(msg, transportCode)` | 用到(分類);`retries:0` 不受「耗盡改為 `NetworkError`」影響 | 補測試 |
| derivatives `modifyOrder` 增 `reduceOnly`、`accountTradeList` 文件改為僅可查近 3 個月(原 6 個月)、`getIncomeHistory` 無關 | 未用到 `modifyOrder`;`accountTradeList` 為交易所端限制,本套件不另設範圍 | 記於經驗檔 |

**測試**:`test/api-binaFakeSdkCompat.test.mjs`(①～⑥各有案;站點與棄用掃描器含自測,棄用掃描另斷言 `orderOco` 確被標為棄用以防掃描器失效;值為 `BigInt` 者以 `assert.ok(a === b, '訊息')` 斷言).

## R-TEST 測試分層

| 層 | 檔 | 範圍 | 連外 |
|---|---|---|---|
| 單元 | `test/unit-classifyBinaErr.test.mjs`、`test/unit-calcContractQuantity.test.mjs`、`test/unit-calcContractUnitsQuantity.test.mjs`、`test/unit-checkOrderParams.test.mjs`、`test/unit-ott.test.mjs`(子行程,`test/tools/ottNowRunner.mjs`) | 分類表、下單量(依金額、依單位數)、下單參數之判定與轉換(R-ORDERPARAM)、回測套件之台北現在字串(依賴契約) | 否 |
| 假伺服器 | `test/api-binaFake*.test.mjs`(含 `api-binaFakeSdkCompat.test.mjs`、`api-binaFakeMarketUnits.test.mjs`、`api-binaFakeNoBaseUnit.test.mjs`〔子行程,`test/tools/noBaseUnitRun.mjs`、`noBaseUnitHook.mjs`〕、`api-binaFakeHostTz.test.mjs`〔子行程,`test/tools/hostTzRun.mjs`〕、`api-binaFakeRespTime.test.mjs`、`api-binaFakeExampleHistory.test.mjs`〔子行程實跑範例腳本〕、`api-binaFakeSdkTreeDiff.test.mjs`〔子行程,SDK 升版對拍工具 `test/tools/sdkTreeDiff/` 之自檢,R-SDK〕)、`test/tools/binaFakeServer.mjs`(固定埠 8297) | 全部錯誤語意,決定性 | 否(`test/tools/binaNetGuard.mjs` 於網路層攔非 loopback) |
| 測試端點 | `test/api-binaDemo*.test.mjs` | 真實端點之成功路徑與契約 | 是;**預設略過,`BINA_LIVE_TEST=1` 才跑**;主機白名單、記憶體內抹除正式金鑰、測前測後確認帳戶已清回 |

`package.json` 之 test 字串不變.假伺服器以 `basePath` 導向,不用 `axios.defaults.baseURL`(方案要擋它).`@binance/common` 2.4.5、2.5.2、2.5.6、2.5.7 之 `validateTLSUrl` 皆未被 REST 路徑呼叫(2.5.7 於 common 內只有定義與匯出,spot、derivatives 之 `dist` 無呼叫),http 可用;升版若啟用,改走本機 https.

**改動範圍 → 測試檔**:本套件無瀏覽器 e2e;`src/` 任何改動跑全部離線測試.
