# 狀態

本檔記當前已開發功能之最新狀態,為現況;藍圖見 `sgud/rule/rulebook.md`(索引;各條在其所列之分冊 `rulebook_<類型>.md`).只記現況,過程寫入 `sgud/exp/experience.md`.

## 功能現況

| 功能 | 狀態 | 帳本 | 測試 |
|---|---|---|---|
| 統一 client、fail-closed | 已做 | R-CLIENT、R-FAILCLOSED | `test/api-binaFakeClient.test.mjs` |
| 讀取設定檔(`src/getSettings.mjs`,範例腳本用):不存在、讀不到、不是合法 JSON5 各以固定訊息與 `code` 拋出,不含路徑與內容 | 已做(README〈Breaking changes〉已記) | R-SETTINGS(`rulebook_input.md`) | `test/unit-getSettings.test.mjs` |
| 決定端點、帳戶設定、時限與查詢範圍之鍵給了而無效即拋(`opt.forceTest`、`st.forTestAll`、`st.binance.forTest`;`opt.setLever`、`opt.setCrossMargin`、`opt.setDualSide`、`opt.entryDeadlineMs`;查單之 `opt.symbol`);`opt` 本身給了而非一般物件即拋(19 支入口,dspec V4);撤單目標、查單 `ids`、`o` 內之識別碼給了而無效即拋(即使另有有效者);交易所單號收數字字串、BigInt 與安全整數.`opt` 直接以 wsemi `getOptReader` 讀,`st`、`ids`、`o` 經 `src/getStrictReader.mjs` | 已做(README〈Breaking changes〉已記);只經本機假伺服器 | R-STRICTOPT、R-EXCHANGEID(`rulebook_input.md`)、R-FAILCLOSED | `test/api-binaFakeClient.test.mjs` T65、V4、`test/api-binaFakeMarket.test.mjs` T62、T66、`test/api-binaFakeMarketUnits.test.mjs`、`test/api-binaFakeRead.test.mjs` T39、K2、K3、`test/api-binaFakeCancel.test.mjs` T31、K2、`test/api-binaFakeResidual.test.mjs` T32 |
| 錯誤分類 | 已做 | R-ERRCLASS | `test/unit-classifyBinaErr.test.mjs`、`test/api-binaFakeMatrix.test.mjs` |
| 讀取重試 | 已做 | R-READ | `test/api-binaFakeRead.test.mjs` |
| 回查狀態機 | 已做;`judgeNotExecuted` 暫依 §9 二之甲,**使用者尚在裁示** | R-RECONCILE | `test/api-binaFakeReconcile.test.mjs` |
| Market 各階段與 outcome | 已做 | R-NORESEND、R-PROTECT | `test/api-binaFakeMarket.test.mjs` |
| PlaceProtection | 已做 | R-PROTECT | `test/api-binaFakeProtect.test.mjs` |
| MarketEntry | 已做 | R-NORESEND | `test/api-binaFakeMarketEntry.test.mjs` |
| 以單位數定量(MarketUnits、`calcContractUnitsQuantity`、兩個規則轉換、送單前之檢查;每單名目之上限必給;規則與緩衝之判定交回測套件之 `buildBaseUnitNotional`;打包檔以 external 取已安裝之回測套件) | 已做;只經本機假伺服器,正式與測試端點未實測;打包檔之 external 已以 `./tmp/` 之實際打包驗證(2026-11-18),`dist/` 待發布流程重建 | R-UNITS | `test/unit-calcContractUnitsQuantity.test.mjs`、`test/api-binaFakeMarketUnits.test.mjs`、`test/api-binaFakeNoBaseUnit.test.mjs`、`test/api-binaFakeMatrix.test.mjs`(MarketUnits 列)、`test/api-binaFakeClient.test.mjs` T64 |
| 取消語意 | 已做 | R-CANCEL | `test/api-binaFakeCancel.test.mjs` |
| 殘單判定 | 已做 | R-RESIDUAL | `test/api-binaFakeResidual.test.mjs` |
| 查詢(QueryOrderInfo、QueryOrderByClientId、History、Trades) | 已做 | R-READ | `test/api-binaFakeRead.test.mjs` |
| 現貨第一階段 | 已做;未實測 | R-CLIENT、R-ERRCLASS | `test/api-binaFakeSpot.test.mjs` |
| SDK 升版相容(spot 35.0.3、derivatives 39.0.9、common 2.5.8;2026-12-16 由 35.0.2、39.0.8、2.5.7 升,發布包只差版本字串) | 已做;站點無須改呼叫(2026-12-08、2026-12-12、2026-12-16 三次升版 `src/` 皆未改);新舊相依樹對拍工具入包(`test/tools/sdkTreeDiff/`,作法見 R-SDK〈對拍工具〉);`dist/` 內打包之 SDK 待發布流程重建才換新;合約成交明細 `commissionAsset` 之 `null` 正規化為 `''` | R-SDK | `test/api-binaFakeSdkCompat.test.mjs`、`test/api-binaFakeSdkTreeDiff.test.mjs` |
| 連外測試 | 明確啟用(`BINA_LIVE_TEST=1`) | R-TEST | `test/api-binaDemo*.test.mjs` |
| 日期與時間處理(不自留時間函數:`ott`、`nowTpeStr`、`nowTpeStrp` 取 `w-trade-backtest/src/ott.mjs`,`src/ott.mjs` 已刪;曆法運算用 wsemi;下限 w-trade-backtest 1.1.71、wsemi 1.9.99) | 已做(README〈Breaking changes〉已記) | R-DATE | `test/api-binaFakeHostTz.test.mjs`、`test/unit-ott.test.mjs` |
| 回傳之時間字串欄(下單類、History、Trades)缺值回 `''` | 已做(README〈Breaking changes〉已記) | R-DATE 規則 6 | `test/api-binaFakeRespTime.test.mjs` |
| 範例腳本之成交配對(algo 單以 `actualOrderId`) | 已做 | R-EXAMPLE | `test/api-binaFakeExampleHistory.test.mjs` |
| 歷史查詢起訖之檢測(History、Trades) | 已做(README〈Breaking changes〉已記) | R-INPUT | `test/api-binaFakeTimeRange.test.mjs` |
| 下單參數於送單前嚴格判定(各下單入口之位數設定限 0～100 之整數;合約市價之 `uTrade` 取至 2 位小數後 ≥ 0.01、`st.uTrade`／`st.notional`／`st.quantityLow` 給了須為有效數字;補掛保護送轉換後之一般十進位;皆於第一個對外請求之前) | 已做(README〈Breaking changes〉已記);只經本機假伺服器 | R-ORDERPARAM(`rulebook_order.md`) | `test/unit-checkOrderParams.test.mjs`、`test/unit-calcContractQuantity.test.mjs`、`test/api-binaFakeOrderParams.test.mjs` |
| 送單之數量與止盈止損價以十進位計算(SpotLimit 之數量與止盈止損價、限價取位後為 0 即拒;SpotMarket 之 OCO 數量與止盈止損價、成交金額非有效數字即 `BUY_UNPROTECTABLE`;Market、MarketUnits 之止盈止損價;`calcContractQuantity` 之放大與格式化;單一實作在 `src/checkOrderParams.mjs`) | 已做(README〈Breaking changes〉已記);只經本機假伺服器;交易規則之精度(exchangeInfo)本套件不取,由呼叫端以 `opt.symbolRule` 注入(下一列),未給者位數仍取設定 | R-ORDERPARAM-07(`rulebook_order.md`) | `test/api-binaFakeOrderDecimal.test.mjs`、`test/unit-checkOrderParams.test.mjs`、`test/unit-calcContractQuantity.test.mjs` |
| 交易規則注入與取位為 0 即拒(`opt.symbolRule` = `{ tickSize, stepSize, minNotional? }` 之十進位字串或數字:數量向下取至步長整數倍、限價與止盈止損價四捨五入至跳動單位整數倍、`minNotional` 給了則送單前判、無效之 `symbolRule` 於任何請求之前以固定訊息拒;四個下單入口;`getSymbolRuleFromContractInfor` 自 `opBinaContractQuerySymbolInfor` 之回傳導出合約之規則,純函數、不新增請求;SpotLimit 之限價與數量、合約市價與依單位數之數量與止盈止損價取位為 0 皆於進場請求之前拒;SpotMarket 之均價於買入後才知,取位為 0 維持 `BUY_UNPROTECTABLE`) | 已做(README〈Breaking changes〉已記);只經本機假伺服器,未連網;未給 `symbolRule` 者送出內容與修前逐位相同(取位為 0 之拒絕除外);買入前以報價預測之評估見經驗檔,未實作 | R-ORDERPARAM-08(`rulebook_order.md`) | `test/unit-orderSymbolRule.test.mjs`、`test/api-binaFakeSymbolRule.test.mjs`(獨立 BigInt 參照解在 `test/tools/decOracle.mjs`) |

## 待辦與已知缺口

### 正式端點首跑驗收(發布後由人執行,全部只有測試端點證據)

1. 市價單 `RESULT` 回 FILLED、欄位、延遲 p99.
2. hedge 模式超量平倉、無部位時條件單觸發是否反向(測試端點反向;結果影響 R-PROTECT 殘餘風險、R-RESIDUAL、先進場後掛保護之理由,§9 一 A).
3. 開啟中同 `clientAlgoId`、`newClientOrderId` 之 -4116;觸發後 ID 不佔位.
4. 查單與部位之落後.
5. `recvWindow`、時鐘差、`-1021` 兩種訊息.
6. 延遲尖峰之真實持續時間(定 `BINA_TIMEOUT_MS`,暫定 3000).
7. `closePosition`(若採用;§9 三現行為甲維持數量型,待正式端點驗證後複議).

### 以單位數定量(R-UNITS)之待辦

- 新入口 `opBinaContractMarketUnits` 只經本機假伺服器;測試端點與正式端點未實測(連外測試未擴及新入口).
- `dist/` 由發布流程重建後,以 R-UNITS〈打包之驗證〉之作法抽驗一次(打包檔取已安裝之回測套件、缺檔即拋).

### 現貨第二階段(未做;需現貨測試網金鑰與實測)

現貨查單與撤單之對外操作、未知回查、OCO／OTOCO 之冪等規則與部分成交狀態機、手續費自買入資產扣除時 OCO 數量(`src/opBinaSpotMarket.mjs` 之 quantity,P32 未實測).

### 尚未盤點之交易專案

實際交易專案未盤點(使用者已決延後):須配合 README〈Breaking changes〉與〈呼叫端義務〉,現況是否已把 tdid 與意圖落盤未知.

### 待裁示

- §9 二:逾時、過視窗查無、部位未變之回報.暫依甲(`NOT_ENTERED`,帶 `confirmedBy`);改動點為 `src/reconcileBinaOrder.mjs` 之 `judgeNotExecuted`.

### 已知限制

- JSON5 對字串內未跳脫之 U+2028、U+2029 以 `console.warn` 提示(只印該字元之跳脫碼),`getSettings` 未攔.
- History、Trades 之非字串起訖不檢測內容,由注入之 `ott` 解讀(無效者以「起須早於訖」之訊息拒;以回測套件之 `ott`,`true`、`false`、一般物件為無效).
- wsemi 1.9.97 起 `isfun` 以 `typeof` 判定:原被判非函數之可呼叫值(async generator 函數、已撤銷之函數 Proxy、帶偽 `Symbol.toStringTag` 之函數)現當作函數.以之為 `ott` 不再由 `invalid ott` 拒收,結果取決於其回傳值(同其他函數;回傳型別不符者,下單類照常下單、時間欄留空);以之為 `opt.onTrace` 者現會收到事件.
- `timeout` 為閒置型:回應緩慢滴入可超過 `timeout`;SDK 無 abort 接口,刻意不做硬時限.
- 殘餘風險(測試端點皆反向):止損掛好後、止盈送出前觸發(約 600ms 窗),止盈成孤單;一腳成交後另一腳留到下一次 CancelResidual;其他流程或人工減倉後,數量型保護單超量.
- 測試帳戶之 `closePosition` 固定超量異常,來源未明;本套件不用它.
- 合約 `accountTradeList` 依 SDK 39 文件僅可查近 3 個月(原 6 個月),為交易所端限制,本套件不設範圍,超出者由交易所回覆.
- `@binance/common` 之 `NetworkError.transportCode`(如 `ECONNREFUSED`)刻意不用於判定:單憑傳輸層代碼不足以斷定請求未到達交易所,錯誤分類維持 `NetworkError` 一律未知.
- 下單參數(R-ORDERPARAM)之已知限制見 `sgud/rule/rulebook_order.md` R-ORDERPARAM〈已知限制〉:位數上限 100 為格式化之範圍而非交易所之精度(超過交易所精度者由交易所拒;現貨市價於買入後之 OCO、合約市價於進場後之止損止盈因此被拒時部位未受保護)、標記價極小(小於 5e-9)時於標記價之後才失敗、取位之 wsemi `dig` 於位數 ≳ 17 時印出二進位展開之末位(已記回饋).取位後為 0 之數量或止盈止損價已於排程第 1111 項改為送單前拒(SpotLimit、合約市價、依單位數;現貨市價之均價於買入後才知,仍於買入後歸 `BUY_UNPROTECTABLE`,部位未受保護;帳本已知限制 (6)(7)).現貨限價之數量浮點截位(EB-D6)已於排程第 1106 項改為十進位.

### 交易規則之精度(已裁示,排程第 1111 項)

- 位數之來源:主控裁示由呼叫端以 `opt.symbolRule` 注入(本套件不連 exchangeInfo、不快取);未給者維持位數設定(0～100).合約之規則可由 `getSymbolRuleFromContractInfor(opBinaContractQuerySymbolInfor 之回傳)` 導出,現貨由呼叫端自取.
- 現貨市價於買入前以報價預測均價而拒(額外請求、價差、誤拒機率之比較)已評估,未實作,結論見 `sgud/exp/experience.md`(排程第 1111 項);是否實作待使用端需求.

## 最近一次驗證

2027-01-01 讀取設定檔之失敗改固定訊息、兩處判定改用 wsemi 函數(xb2142;R-SETTINGS、R-UNITS-04、R-ORDERPARAM-03;現行 1.0.109,版號未改):離線全套 532 通過、18 略過(連外)、0 失敗(前次 522,新增 10 案);新增與改寫之案對改前 `src/` 紅 7 案,`hasNotional` 之替換為行為相同(只改回該檔不轉紅,由變異證明);改動行機械變異 31 項全殺;新舊對拍:設定檔 6018 組(成功者回傳全同,失敗者只差固定訊息、型別與 `code`)、數量計算 52810 組(只 `opt` 帶標籤且有鍵讀取即拋錯或為陷阱拋錯之 `Proxy` 者有變,72 格);打包與 `jsdoc` 於暫存夾實跑通過;連外測試未跑(安全界線);另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建.

2026-12-29 打包改取 axios、ws 之 Node 版(R-CLIENT;`toolg/gDistRollup.mjs` 加 `runin: 'nodejs'` 並列全所用之 Node 內建模組;`src/` 未改):以解析鉤子把 17 個假伺服器測試檔所匯入之 `src/WExchangeBinance.mjs` 換成打包檔,新舊打包檔皆 426 通過、1 失敗,失敗者同為 T64(測試設定安裝版 axios 之全域 baseURL,打包檔自帶一份故不受影響).回測套件之惰性載入(R-UNITS〈打包之驗證〉)以 `test/api-binaFakeNoBaseUnit.test.mjs` 對新打包檔跑 4 案皆過.只連本機假伺服器.

2026-12-26 發布前驗證(1.0.106,wsemi 1.9.127):離線全套 522 通過、18 略過(連外)、0 失敗.另以獨立程式對 19 個對外函數 × 端點旗標三處(另加讀取即拋錯者)× 13 種無效值共 760 格:全部於送出任何請求前以固定訊息拒絕,假伺服器收到 0 筆請求、連外嘗試 0.

2026-12-26 交易所單號收 BigInt(排程第 1644 項第三輪,R-EXCHANGEID;版號未改、未發布):離線全套 522 通過、18 略過(連外)、0 失敗(第二輪 517,新增 5 案、改寫 3 案);另以未發布之 wsemi 1.9.128 跑同一套結果相同(522／18／0,略過名單相同);新增與改寫之案對第二輪之 `src/` 紅 5 案(另 3 案改前即通過:套件內部流程與回傳單號之對照 2 案、無效單號之既有案 1 案),逐點改回與變異 29 項全紅;新舊對拍(舊版為 1.0.105 之 `src/`)有效輸入 801 情境、2408 請求與 555 情境、937 請求皆 0 差;單號為 BigInt 之 24 情境另列:10 情境由拒收變為可用(請求內之單號逐位正確),14 情境相同;比對器自檢 21/21;`jsdoc` 於暫存夾實跑通過;打包未重跑;連外測試未跑(安全界線);`dist/` 未重建.

2026-12-26 `opt` 本身依 dspec V4 與參數物件內之識別碼給了而無效即拋(排程第 1644 項第二輪,R-STRICTOPT 規則 2～6;版號未改、未發布):離線全套 517 通過、18 略過(連外)、0 失敗(第一輪 509,新增 9 案、移除釘住舊行為之 1 案);另以未發布之 wsemi 1.9.128 跑同一套結果相同(517／18／0,略過名單相同);新增案對第一輪之 `src/` 紅 8 案(另 1 案為未給與有效值之對照),逐點改回與變異 52 項全紅;新舊對拍(舊版為 1.0.105 之 `src/`)948 情境:147 情境為非一般物件之 `opt`(新版皆拋固定訊息、請求 0 次),其餘 801 情境、2408 請求 0 差;另加有效識別碼與回調事件 555 情境、937 請求 0 差;比對器自檢 21/21;`jsdoc` 於暫存夾實跑通過;打包未重跑(相依之模組與第一輪相同);連外測試未跑(安全界線);`dist/` 未重建.

2026-12-26 給了而無效即拋(排程第 1644 項,R-STRICTOPT、R-FAILCLOSED、R-DATE 規則 6;版號未改、未發布):離線全套 509 通過、18 略過(連外)、0 失敗(改前 502,新增 7 案、改寫 2 案);另以未發布之 wsemi 1.9.128 跑同一套結果相同(509／18／0);新測試對改前 `src/` 紅 13 案,逐點改回與變異 19 項全紅;盤點 31 鍵 × 19 支操作 × 無效值共 3249 格,改變者 381 格皆為本輪之鍵且請求 0 次;有效輸入之新舊對拍 948 情境(`runScenarios.mjs` 56 加本輪 892)、2756 請求 0 差,比對器自檢 21/21,植入 5 種差異皆判得;`jsdoc` 與打包各於暫存夾實跑通過;連外測試未跑(安全界線);另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建.

2026-12-12 交易規則注入 `opt.symbolRule` 與取位為 0 即拒(排程第 1111 項,R-ORDERPARAM-08;版號未改、未發布):離線全套 502 通過、18 略過(連外)、0 失敗,連跑兩次相同(基準 457 通過,略過名單相同;新增 45 案);新增兩檔 45 案於 1.0.95 鏡像上 43 紅 2 綠(綠者為行為保持之對照與變異補案);未給 `symbolRule` 時送出內容前後對拍 937 情境,非預期差異 0、新版對獨立 BigInt oracle 不符 0、取位為 0 之預期新拒收 13 項(對拍工具自驗:多一請求、少一請求、改一個數字皆判得);`jsdoc` 依 `script.txt` 實跑離開碼 0;變異於 583 個候選中取樣 150 項(種子 954)殺 138、存活 11、逾時 1:缺口補案 5 項(重跑殺 5/5,基準 130 案全綠)、等價 7 項附對拍與必不同之對照變異;獨立唯讀外審 5 條(屬實 3、部分屬實 1、誤報 1),據以補測試與改 README;未取樣之 433 個變異候選未跑;另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建.

2026-12-12 規則帳本拆檔與送單之數量、止盈止損價改十進位(排程第 1106 項,EB-D6 與同類;R-ORDERPARAM-07;版號未改、未發布):帳本拆為索引加 5 分冊,機械驗證原檔非空行 256 全數逐字出現、節集合相同(驗證工具自檢 6/6);新測試於修前(HEAD 鏡像)紅 12 案;送出內容對拍 888 情境(隨機 860 個 0 差,界上固定 28 個中 27 個為預期之修正),新版對獨立 BigInt 參照解 0 不符;`calcContractQuantity` 逐區間各 5 萬筆比對只差位數 16～20 之二進位殘值;離線全套 456 通過、18 略過(連外)、0 失敗,連跑兩次相同(改前 444,略過名單相同);變異 197 項殺 182、存活 15,其中 6 項為缺口已補案(重跑殺 6/6)、9 項等價(函數層與呼叫層對拍差異 0,附正對照);補案後全套 457 通過、18 略過、0 失敗,連跑兩次相同;獨立唯讀外審 9 條(屬實 8、部分屬實 1),據以改 README、帳本與經驗,取位後為 0 不拒之兩條記於帳本已知限制 (6)、待裁示;另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建.

2026-12-12 升 spot 35.0.2、derivatives 39.0.8、common 2.5.7(排程第 1104 項,eb1104;版號未改、未發布;`src/` 未改):`npm ls` 為單一份 common 2.5.7;三個發布包逐檔比對——spot 執行碼只差版本字串,derivatives 執行碼只差版本字串(餘為註解)、型別只加選填 `TW_EQUITY?`,common 之第 1~1026 行(REST 區)逐位相同、差異全在 WebSocket 類別,本套件只用 REST;spot「security vulnerabilities」於發布包內無差異碼;R-SDK 六點與盤點指令皆符;新舊相依樹對拍 56 情境(170 請求、161 筆簽署請求簽章全符)請求含標頭、回傳、錯誤 0 差,比對器自檢 21/21、同樹互比 0 差;整套對拍三種配對內容差異皆 0(僅請求數不同者全為唯讀輪詢,同樹互比亦有);離線全套 444 通過(基準 441 + 新測試 3)、18 略過(名單與基準相同)、0 失敗,連跑兩次相同;另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建;`script.txt` 與版號未動.

2026-12-12 下單參數於送單前嚴格判定(R-ORDERPARAM;排程第 1095 項,EB-D1～EB-D5;版號未改、未發布):離線全套 441 通過、18 略過(連外)、0 失敗,連跑兩次相同(改前 415 通過,原案皆照過,略過名單相同);新測試 26 案於修前版紅 10、載入失敗 1 檔(`unit-checkOrderParams`,模組本輪新增)、其餘為刻意之對照與行為保持;新舊版對拍(計算 1504 組、公開入口 36 情境)只差預期之 1 項(位數 `'3.0'` 修前拋原生錯誤);變異 214 項殺 202,存活 12 中 5 項為缺口已補案殺死、7 項等價(隨機對拍差異 0,附正對照);獨立唯讀外審 4 條(屬實 3、部分屬實 1),據以補帳本已知限制(3)(4);另一種配置(發布包解開目錄)之全套未跑;`dist/` 未重建.

2026-12-08 升 spot 35.0.1、derivatives 39.0.7、common 2.5.6(基準 1.0.86,版號未改;`src/` 未改):離線全套 415 通過、18 略過(連外)、0 失敗(改前 412 通過,原案皆照過,略過名單相同);R-SDK 增 3 案,定點變異 10 項全紅;新舊相依樹對拍 30 情境 0 差;暫存打包通過;`dist/` 未重建;獨立唯讀複審之意見皆低嚴重度,據以改正一個測試標題.連外測試未跑(安全界線).

2026-12-04 回傳時間字串欄缺值回 `''`(`src/formatBinaTime.mjs`)與範例成交配對(與上列改引用 `ott` 一併發布;版號未改):離線全套 412 通過、18 略過(連外)、0 失敗(前一輪 403 原案皆照過,略過名單相同);新測試修前 7 紅;變異 35 項全紅(含上一輪之 20 項);合法毫秒改前改後 0 差;`dist/` 已重建,發布包於乾淨目錄驗匯出與缺欄、`null`、合法值.外審未派(B 類 sol、neon、hydrogen 皆額度用盡).連外測試未跑(安全界線).

2026-12-04 改引用回測套件之 `ott`、刪 `src/ott.mjs`(基準 1.0.80,版號未改;w-trade-backtest 1.1.71、wsemi 1.9.99):離線全套 403 通過、18 略過(連外)、0 失敗(改前 367 通過,原案皆照過,略過名單相同);新測試對舊 `ott` 18 紅 18 綠(非台北／UTC 主機之起訖與時間字串、全部主機之年份 0099);變異 20 項全紅;外審 sol 7 條(屬實 7,其中 2 條為本輪之前之行為,記於〈待辦與已知缺口〉);`dist/` 已重建(385,066 位元組,不再內嵌 dayjs),發布包於乾淨目錄在倫敦與台北主機驗匯出、查詢起訖、拒絕案與下單.連外測試未跑(安全界線).

2026-12-04 歷史查詢起訖之檢測(同日接續):離線全套 367 通過、18 略過(連外)、0 失敗;新測試修前 8 紅;變異 14 項全紅;`dist/` 已重建(因 wsemi `istime` 內聯 dayjs,約增 10 KB),發布包於乾淨目錄驗匯出與檢測.

同日稍早,日期處理改用 wsemi(基準 1.0.79,版號未改;wsemi 1.9.97):離線全套 351 通過、18 略過(連外)、0 失敗(改前 336 通過,原案皆照過,略過名單相同);新測試對改前 `src/ott.mjs` 5 紅;變異 18 項全紅;台北、UTC、東京主機上改前改後各 28,760 個瞬時 0 差;`dist/` 已重建,發布包於乾淨目錄匯出 19 個、依金額與依單位數進場及歷史查詢打假伺服器通過.連外測試未跑(安全界線;`test/api-binaDemoQuery.test.mjs` 取區間之寫法有改).

前次(2026-11-18) Gitea #177(以單位數定量;基準 1.0.48,版號未改):離線全套 336 通過、18 略過(連外)、0 失敗(1.0.48 為 294 通過,原案皆照過);新測試修前 50 紅;變異 68 項全紅;依金額定量之前後對拍 0 處不同;`./tmp/` 之實際打包驗證打包檔取已安裝之 `w-trade-backtest`.連外測試未跑(安全界線).

前次(2026-11-03 bf297):離線 283 案全綠(unit＋假伺服器,含 53 站 × 28 結果矩陣);變異 92 條擊殺 91、存活 1 條為等價變異(M34);外審 A、B 各一輪,屬實者已修,C 類額度用盡略過.**連外測試(`test/api-binaDemo*.test.mjs`)尚未跑**:測試鎖未取得,成功回應欄位之嚴格比對(`shapePlaced`、`shapeOrderQuery`、`shapePositions`、`shapeCancel`)與 `httpsAgent keepAlive:false` 未經真實端點驗證,發布前須跑.尚未發布,版本未變(1.0.33).`dist/` 未重建(發布流程自動產製);暫存試打包 UMD 成功,18 支匯出齊全.
