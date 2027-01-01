# 規則帳本:入口檢查

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

本檔於 2026-12-30 續拆為 `rulebook_input.md`(本檔)、`rulebook_order.md`、`rulebook_units.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R-INPUT 入口檢查與訊息

**規則**:依 `dspec/輸入參數之檢測機制.md`:檢測先於副作用(V17);訊息 `invalid <名稱>: must be <種類>`,不回顯值(V19、V20);必須參數無效即拋(K2);`opt` 本身給了而非一般物件即拋(V4,見 R-STRICTOPT 規則 2);opt 之鍵非預期視為未給者只餘觀察回調 `opt.onTrace`(K3),其餘皆屬決定端點、下單內容、時限或查詢範圍之**刻意例外**,給了而無效即拋(端點旗標、帳戶設定、進場時限、查單標的見 R-STRICTOPT;`opBinaContractMarketEntry` 之 `opt.clientOrderId`:此鍵用於去重,靜默換 ID 使去重失效,無效即拋;`opBinaContractMarketUnits` 之 `opt.rule`、`opt.buffer`、`opt.maxNotional`(必給)、`opt.maxUnits`:影響下單數量或金額(dspec §11 視同安全相關 opt),給了而無效即拋、不改用預設,見 R-UNITS);數字類收數字與數字字串,判定通過即轉型、其後用轉換值(K4、K7;R-UNITS 之 `units`、上限、規則、緩衝已套);ID 視為字串(K6),交易所單號另收 BigInt(R-EXCHANGEID).`tdid` 合約 `^[.A-Z:/a-z0-9-]{1,30}$`,現貨 `^[A-Za-z0-9-]{1,30}$`,不含 `_`.

**歷史查詢起訖**(`opBinaContractListOrdersHistory`、`opBinaContractListTradesFilled`;單一判定 `src/checkTimeInput.mjs`):`timeStart`、`timeEnd` 必給(`undefined`、`null` 即拋);字串須通過 wsemi `istime`(存在之時間 `'YYYY-MM-DDTHH:mm:ss'`);非字串(`Date`、毫秒等)交注入之 `ott`;順序為:確認 `ott` 是函數 → 起訖之本檢測 → 呼叫 `ott` 轉毫秒 → 起須早於訖,皆在任何請求之前,兩函數同口徑;訊息 `invalid <名稱>: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`.字串通過 `istime` 即以原值查詢(以回測套件之 `ott`,年份 0000～0099 亦照原年份,檢測值即使用值);`ott` 解讀為無效之非字串值於任何請求前拋 `invalid timeStart: must be earlier than timeEnd`.測試:`test/api-binaFakeTimeRange.test.mjs`、`test/api-binaFakeHostTz.test.mjs`.

**盤點指令**:`git grep -n "throw new Error" -- src` 逐筆看訊息無 `${輸入}`;`git grep -n "checkTimeInput(" -- src`(History、Trades 各起、訖 2 處).

**刻意不套**:`opt.debug`(規格 K3 之 `debug` 由 §7 opt 解析函數統一實作,該函數未定案,規格為草案).

決定下單內容之設定與參數(位數、數量、價格、金額、門檻)之判定見 R-ORDERPARAM(K3 之例外).

## R-SETTINGS 讀取設定檔之失敗以固定訊息與 code 拋出

`src/getSettings.mjs` 讀工作目錄之 `settings.json`(JSON5;存放交易所金鑰),供範例腳本使用,不在聚合入口與打包檔內.依據跨套件規格〈輸入參數之檢測機制〉V20(訊息不帶值、路徑、內容;操作失敗為固定詞彙加 `code`).

**規則**:

1. 讀檔用 wsemi `fsReadText`,失敗以 `chkFsResult(r, 固定訊息)` 拋出(`code` 為系統錯誤碼);解析用 `JSON5.parse`.失敗即拋錯,不當成沒有設定.
2. 三種失敗以 `code` 分辨:

| 情形 | 訊息 | `code` | 其他可列舉之鍵 |
|---|---|---|---|
| 不存在 | `settings.json not found` | `ENOENT` | 無 |
| 讀不到(為資料夾、被占用、無權限等) | `failed to read settings.json` | 系統錯誤碼(`EISDIR`、`EBUSY`、`EPERM`、`EACCES` 等) | 無 |
| 不是合法 JSON5(含空檔、只有註解) | `invalid settings.json: must be valid JSON5` | `E_INVALID_JSON5` | `lineNumber`、`columnNumber`(JSON5 所報之數字) |

3. 錯誤物件之任何部分不含設定檔之路徑與內容之字元;原錯誤不附於任何屬性,`cause` 亦不附(雖不可列舉,`util.inspect` 與 `console.log` 仍會展開).`stack` 內之程式碼位置不在此限.
4. 合法內容之回傳值即 `JSON5.parse` 之結果;檔首之 BOM 為 JSON5 之空白,照常解析.內容是否為物件、各鍵是否齊全由使用各鍵之入口判定,此處不檢.

**盤點指令**:`git grep -n "settings.json" -- src test/tools`(`src` 只 `src/getSettings.mjs`).

**站點判準**:已套 `src/getSettings.mjs`、`test/tools/binaDemoSetup.mjs`(連外測試之工具,經 `getSettings`;只於明確啟用連外測試時執行,未實跑).

**測試**:`test/unit-getSettings.test.mjs`(暫存夾內之假設定檔與假金鑰:不存在、為資料夾、被占用與無權限〔替身〕、BOM、錯在第一列與其後、空檔;斷言 `message`、`stack`、`cause`、各屬性、`util.inspect` 皆無路徑、金鑰與內容字元,並以原錯誤為對照證明判定有效).

## R-STRICTOPT 決定端點、帳戶設定、時限與查詢範圍之鍵給了而無效即拋

需求出處:排程第 1644 項(EB-15～EB-17;使用者裁示:一律拋錯;`opt` 本身與參數物件內之識別碼為 2026-12-26 主控裁定).依據 `dspec/輸入參數之檢測機制.md` §11(連線目標、寫入內容、資料範圍之 opt 比照安全相關 opt).

**規則**:

1. 決定連線目標、下單內容、帳戶設定(槓桿、保證金模式、持倉模式)、時限、撤單或查詢範圍之 opt 與 st 鍵:未給(`undefined`、`null`)取預設,給了而無效即於送任何請求之前拋 `invalid <名稱>: must be <種類>`,不改用預設、不忽略、不改取他處之值;不回顯值.新增此類鍵時同此.
2. **`opt` 本身**(dspec V4;2026-12-26 主控裁定,取代原「非預期之 `opt` 視為未給、類別實例與繼承之鍵照讀」):`undefined`、`null` 視為未給;其餘須為一般物件(原型為 `Object.prototype` 或 `null`),只讀自有屬性,每鍵只取一次;不合者 19 支入口一律於任何請求之前拋 `invalid opt: must be a readable object`.作法:每支入口以 `getOptReader('w-exchange-binance', opt)` 建一個讀取器 `rd`,其後只經 `rd` 讀(決定行為之鍵 `rd.strict`、`rd.strictNum`,`onTrace` 用 `rd.read`),並把 `rd` 交 `getBinaClient`、`getBinaSpotClient`(其嚴格讀取 `forceTest`,故全部入口皆拒);不再以 `get(opt, …)` 或 `getTrace(opt)` 讀.呼叫其他入口者(Residual)只傳本次讀得之值所組之新物件(`{ forceTest, onTrace }`,`forceTest` 為已判定之端點),不傳呼叫端之 `opt`.
3. 值之檢測另有專責函數者(`symbolRule`、`maxNotional`、`maxUnits`、`rule`、`buffer`)以 `rd.strict(鍵, null, () => true, 種類)` 取值後交該函數;不得用 `rd.read`:讀取即拋錯會變成未給.
4. 純觀察之鍵(`opt.onTrace`)非函數或讀取即拋錯視為未給.
5. `st` 與參數物件(查單之 `ids`、`o`)之鍵由 `src/getStrictReader.mjs` 讀(各鍵經 lodash `get` 取值後交 `getOptReader`):路徑鍵(`binance.forTest`)、類別實例與繼承之鍵照讀;V4 只適用 `opt`.
6. **參數物件內之識別碼**(2026-12-26 主控裁定):給了(非 `undefined`、`null`)而無效即於任何請求之前拋,即使另一個有效;未給者維持(以另一個查或撤,皆未給即拒).兩者皆有效:撤單以自訂 ID,查單 `ids` 即拒.交易所單號之有效值見 R-EXCHANGEID(收 BigInt,故列單所得之整個單物件可直接傳入撤單).

**站點全集**(2026-12-26 以 `git grep -n "getOptReader(\|getStrictReader(\|rd\.\|get(opt\|get(st" -- src` 盤點;`get(opt` 只餘純函數 `src/calcContractQuantity.mjs`,`getOptReader(` 為 18 檔各 1 處〔MarketUnits 與 Market 共用〕加 `getStrictReader.mjs`):

| 鍵 | 入口 | 有效值 | 判定 | 狀態 |
|---|---|---|---|---|
| `opt` 本身 | 全部 19 支 | 一般物件;`undefined`、`null` 為未給 | `getOptReader`(規則 2) | 已套 |
| `opt.forceTest`、`st.forTestAll`、`st.binance.forTest` | 全部 19 支 | 布林 | `src/getBinaClient.mjs` 之 `getForTest`(`opt` 以 `rd`,`st` 以 `getStrictReader`),R-FAILCLOSED | 已套 |
| `opt.setLever`、`opt.setCrossMargin`、`opt.setDualSide` | Market、MarketUnits | 布林 | `rd.strict`(`runContractMarket`) | 已套 |
| `opt.entryDeadlineMs` | Market、MarketUnits | 大於 0 且不超過 2147483647 之數字或數字字串(dspec §3.7 逾時毫秒),其後用轉換值 | 同上,`rd.strictNum` | 已套 |
| `opt.symbol` | QueryOrderByClientId | 非空字串 | `rd.strict` | 已套 |
| `opt.symbolRule` | 四個下單入口 | 見 R-ORDERPARAM-08 | `readSymbolRule` | 已套 |
| `opt.maxNotional`、`opt.maxUnits`、`opt.rule`、`opt.buffer` | MarketUnits | 見 R-UNITS | `checkContract*` | 已套 |
| `opt.clientOrderId` | MarketEntry | 見 R-INPUT | `rd.strict`(`src/opBinaContractMarketEntry.mjs`) | 已套 |
| `st.uTrade`、`st.notional`、`st.quantityLow`、`st.digXxx` | 見 R-ORDERPARAM | 見 R-ORDERPARAM-02、03 | `readOptNum`、`readOptDigits` | 已套 |
| `st.binance.basePath*`、`st.binance.api*`、`st.symbol` | 見 R-FAILCLOSED | 見 R-FAILCLOSED | `checkEndpoint` | 已套(只檢本次端點所用者;另一端點之網址與金鑰不讀) |
| `opt.onTrace` | 全部有回調者 | 函數 | `rd.read` 取值後交 `getTrace` | 刻意不套(規則 4) |
| 撤單目標之 `orderId`、`clientOrderId`(`algoId`、`clientAlgoId`) | CancelOrder、CancelAlgoOrder | 見 R-EXCHANGEID;非空字串 | `src/cancelBinaSingle.mjs` 之 `parseCancelTarget`(目標亦可為單一 ID,訊息之名稱不帶物件名,故不經 `getStrictReader`) | 已套(規則 6) |
| `ids.clientOrderId`、`ids.clientAlgoId` | QueryOrderByClientId | 非空字串 | `getStrictReader` | 已套(規則 6) |
| `o.tdid`、`o.idEntry`、`o.idTp`、`o.idSl` | QueryOrderInfo | 非空字串;見 R-EXCHANGEID | `getStrictReader` | 已套(規則 6) |
| 純函數 `calcContractQuantity`、`calcContractUnitsQuantity` 之 `opt` | 非對外操作(不送請求) | 見 R-ORDERPARAM、R-UNITS | 各自之檢測 | 刻意不套規則 2(裁定範圍為 19 支入口) |

**測試**:`test/api-binaFakeClient.test.mjs` T65、V4(21 種非一般物件 × 19 支入口;只讀自有屬性;每鍵只取一次;讀取即拋錯;Residual 之子操作),`test/api-binaFakeCancel.test.mjs` K2(撤單目標),`test/api-binaFakeMarket.test.mjs` T62、T66,`test/api-binaFakeMarketUnits.test.mjs`(輸入檢測先於任何請求),`test/api-binaFakeRead.test.mjs` T39、K2(查單 `ids`、`o`)、K3.

## R-EXCHANGEID 交易所單號以 isExchangeId 判定並以字串送出

需求出處:排程第 1644 項第三輪(2026-12-26 主控裁定:收 BigInt).依據:SDK(`@binance/common`)以 `json-with-bigint` 解析回應,大於 `Number.MAX_SAFE_INTEGER` 之整數為 BigInt、其餘為數字,故列單所得之單號兩種型別皆可能;K6 之 ID 視為字串.

**規則**:

1. 收呼叫端所給之交易所單號(普通單之 `orderId`、algo 單之 `algoId`)處,一律以 `src/isExchangeId.mjs` 判定:大於 0 之數字字串(`^[1-9][0-9]*$`)、大於 0 之 BigInt、大於 0 之安全整數;其餘(0、負值、小數、大於安全整數之數字等)於送任何請求之前拋 `invalid <名稱>: must be a positive integer given as a numeric string, a BigInt or a safe integer`(種類取 `DESC_EXCHANGE_ID`).
2. 大於安全整數之數字已失真,送出可能撤到或查到別的單,故拒而不轉字串照送;訊息指明用字串或 BigInt.
3. 通過者以 `String()` 轉為字串後送出,不經 `Number()`;套件內部接手回應之單號(再送、比對、回傳)以 `cstr` 轉字串後使用,比對亦以字串.
4. 測試之假伺服器以整數字面值回大於安全整數之單號(`test/tools/binaFakeServer.mjs` 之 `toJson`),使 SDK 解析所得之型別與交易所相同;驗「請求內之單號逐位正確」時,另放一張單號為失真後之值之單,斷言它未被撤.

**站點全集**(2026-12-26 以 `git grep -nE "orderId|algoId|idEntry|idTp|idSl|actualOrderId" -- src` 盤點):

| 站點 | 單號之來源 | 處置 | 狀態 |
|---|---|---|---|
| CancelOrder 之 `orderId`(單一值、`{ orderId }`、列單之整個單物件) | 呼叫端 | `parseCancelTarget`:規則 1、`String()` | 已套 |
| CancelAlgoOrder 之 `algoId`(同上三種) | 呼叫端 | 同上 | 已套 |
| QueryOrderInfo 之 `o.idEntry`、`o.idTp`、`o.idSl` | 呼叫端 | `getStrictReader` 加規則 1、`String()` | 已套 |
| `src/cancelBinaSingle.mjs` 撤單狀態未知後之再送與回查比對 | 列單、回應 | `cstr` | 已套(規則 3) |
| `src/readBinaLeg.mjs` 之 algo 腿比對 | 回應 | `cstr` | 已套(規則 3) |
| CancelResidualOrders 交 CancelOrder、CancelAlgoOrder 之單號 | 列單 | `cstr(o.orderId)`(algo 單之 `orderId` 為列單所鏡射之 `algoId` 字串) | 已套(規則 3) |
| ListOrders 之 algo 單 `orderId`;ListOrdersHistory 之 `orderId`、`actualOrderId`;ListTradesFilled 之 `id`、`orderId`;Market、MarketUnits 之 `idEntry` 與 `err.state` 內之單號;`src/placeBinaProtect.mjs` 之 `algoId`;QueryOrderInfo 回傳之 `idEntry`、`idTp`、`idSl`;SpotMarket 之 `buyInfo.orderId` | 回應 | 回傳字串 | 已套(規則 3) |
| ListOrders 之普通單 `orderId` 與 algo 單 `algoId`、MarketEntry 之 `orderId`、QueryOrderByClientId 之 `order`、QueryOrderInfo 之 `resEntry`、`resTp`、`resSl` | 回應 | 原樣回傳(數字或 BigInt;README〈交易所單號〉已記) | 刻意不套(交易所之原始欄位) |
| `src/classifyBinaErr.mjs` 之 `hasId` | 回應 | 只判有無 | 不適用 |
| QueryOrderByClientId 之 `ids`、MarketEntry 之 `opt.clientOrderId`、各入口之 `tdid` | 呼叫端 | 自訂 ID,不是交易所單號(R-STRICTOPT 規則 6、R-INPUT) | 不適用 |

**測試**:`test/api-binaFakeCancel.test.mjs` T31(BigInt 之五種傳法、數字型之安全整數界)、K2;`test/api-binaFakeRead.test.mjs` T39(查單三腳、各操作回傳之單號逐位正確)、K2;`test/api-binaFakeResidual.test.mjs` T32(普通單與 algo 單各一).
