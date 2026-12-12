# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

盤點指令一律於套件根以 Grep 工具或 `git grep` 執行;站點表之判準分「已套／未套／刻意不套」.

## R-CLIENT 統一 client

**規則**:全部幣安請求之 client 只由 `src/getBinaClient.mjs` 之 `getBinaClient`(合約)、`getBinaSpotClient`(現貨)建立;固定 `timeout: BINA_TIMEOUT_MS(3000,暫定,單一常數)`、`retries: 0`、`backoff: 0`;每個簽章請求顯式傳 `recvWindow`(`BINA_RECV_WINDOW_MS` 5000).

**理由**:SDK 預設 1 秒逾時,GET/DELETE 沿用舊時間戳重送(得 -1021);`retries:N` 是總次數且耗盡時拋無類別 `Error`.重試交本套件,每次重新呼叫即重新簽章.另固定 `httpsAgent: new https.Agent({ keepAlive: false })`:SDK 預設每請求新建 keep-alive Agent 且不銷毀,閒置連線累積;共用連線又會多出「閒置被對方關閉」之未知結果,故維持每請求新連線、回應後即關.

**盤點指令**:

```
git grep -n "new DerivativesTradingUsdsFutures\|new Spot(" -- src        # 應只在 src/getBinaClient.mjs,各 1 處
git grep -n "client\.restAPI\." -- src                                   # 站點全集
git grep -n "console\.log(" -- src | git grep -v "//"                    # 應無未註解者(診斷 D2)
```

**站點全集**(對外 19 支;請求站點見下):

| 操作 | 站點 | recvWindow | 已套 |
|---|---|---|---|
| Market、MarketUnits(共用 `runContractMarket`) | queryOrder(閘)、changeInitialLeverage、changeMarginType、changePositionMode、markPrice(不簽章,刻意不帶)、positionInformationV3、newOrder | 帶 | 已套 |
| placeBinaProtect(Market、PlaceProtection 共用) | newAlgoOrder、currentAllAlgoOpenOrders、queryAlgoOrder、queryOrder、positionInformationV3 | 帶 | 已套 |
| reconcileBinaOrder(Market、MarketEntry 共用) | queryOrder、positionInformationV3 | 帶 | 已套 |
| MarketEntry | queryOrder(呼叫端給 ID 才過閘)、positionInformationV3、newOrder | 帶 | 已套 |
| QuerySymbol | exchangeInformation(不簽章,刻意不帶) | — | 已套 |
| QueryAccount | accountInformationV3 | 帶 | 已套 |
| QueryPosition | positionInformationV3 | 帶 | 已套 |
| QueryOrderInfo、QueryOrderByClientId(`readBinaLeg`) | queryOrder、currentAllAlgoOpenOrders、queryAlgoOrder | 帶 | 已套 |
| ListOrders | currentAllOpenOrders、currentAllAlgoOpenOrders | 帶 | 已套 |
| History | allOrders、queryAllAlgoOrders | 帶 | 已套 |
| Trades | accountTradeList | 帶 | 已套 |
| CancelOrder、CancelAlgo(`cancelBinaSingle`) | cancelOrder/cancelAlgoOrder、currentAllOpenOrders/currentAllAlgoOpenOrders、queryOrder/queryAlgoOrder | 帶 | 已套 |
| CancelAll、CancelAllAlgo(`cancelBinaAll`) | cancelAllOpenOrders/cancelAllAlgoOpenOrders、開啟清單 | 帶 | 已套 |
| Residual | 轉呼叫上列,opt 全部下傳 | 帶 | 已套 |
| SpotMarket | newOrder、orderListOco | 帶 | 已套 |
| SpotLimit | orderListOtoco | 帶 | 已套 |

**測試**:`test/api-binaFakeClient.test.mjs`(recvWindow)、`test/api-binaFakeRead.test.mjs`(T01～T04)、T39 變異 M39.

## R-FAILCLOSED 入口 fail-closed

**規則**:任何請求之前擋下:`basePath` 空或非網址、金鑰空、用到 symbol 者 symbol 空;`forTest` 為 true 而 basePath 之主機為正式端點(主機小寫並去尾隨點,以 SDK 匯出常數比對,另含 `fapi\d*.binance.com`、`api\d*.binance.com`);`axios.defaults.baseURL` 非空(全域設定會蓋過 basePath,`@binance/common/dist/index.mjs` 之 `httpRequestFunction`(2.5.7 為第 314 行,以 `globalAxios.defaults?.baseURL` 搜尋該處)).`forTest` 判定順序 `opt.forceTest` > `st.forTestAll` > `st.binance.forTest`,皆非布林預設 true.

**盤點指令**:`git grep -n "getBinaClient\|getBinaSpotClient" -- src`(每支對外操作恰 1 處,Residual 另由子操作檢查;MarketUnits 經 `runContractMarket` 與 Market 共用同 1 處).

**站點全集**:全部 19 支對外操作(含 MarketUnits);`useSymbol:false` 者為 MarketEntry、QuerySymbol、QueryAccount(以參數或無需 symbol),QueryOrderByClientId 於給 `opt.symbol` 時.

**測試**:`test/api-binaFakeClient.test.mjs` T64(全部操作參數化,請求 0 次)、T42.

## R-ERRCLASS 錯誤分類(預設未知,確定被拒採白名單)

**規則**:`src/classifyBinaErr.mjs` 為單一來源.`execState`:`notExecuted`、`unknown`;組合操作另有 `executed`(進場或買入已成交);`TDID_USED`、`ID_USED`、`TDID_IN_FLIGHT` 為 `unknown` 並帶 `state.sentThisCall:false`(本次未送單,前次可能已成交,不得回 notExecuted 誘使換新 ID 重下).對外錯誤一律 `BinaOpError`,帶 `execState`、`binance{kind,code,httpStatus,sdkErrorName,source,attempts,msg}`,原錯在 `cause`.呼叫端不比對訊息.

| 來源 | 寫入語意 | 讀取可重試 |
|---|---|---|
| `RequiredError`(未送出) | notExecuted | 否 |
| `NetworkError` | unknown(source:network) | 是 |
| `ServerError`(任何 5xx) | unknown(source:server) | 是 |
| `ConnectorClientError`(含 408,不論有無碼) | unknown(source:server) | 是 |
| `-1006 -1007 -1000 -1001 -1008` | unknown(source:server) | 是 |
| 本體無法解析或不符成功形狀(`BinaBodyError`) | unknown(source:server) | 是 |
| 4xx 無數字碼 | unknown(source:server);429、418 之 kind 為 rateLimited | 否 |
| 白名單 `-1021 -5028 -1022 -1102 -1111 -1121 -2015 -2018 -2019 -2021 -2022 -2024 -2025 -4005 -4015 -4045 -4061 -4164 -1003 -1015` | notExecuted(`-1003 -1015` 或 429、418 之 kind 為 rateLimited) | 否 |
| `-2011` | unknown,kind notOpen:語意只在取消站成立(單已不在開啟中,查清終局);他站收到走未知 | 否 |
| `-2013` | unknown,kind notObserved:本次未觀察到,**不是未執行之定論** | 否 |
| `-4116` | unknown,kind duplicate | 否 |
| `-4046 -4059` | unknown,kind noChange:語意只在帳戶設定站成立(無須變更,不比對字串);他站收到走未知 | 否 |
| 其他帶碼 4xx | unknown(kind unlistedCode;429、418 之 kind 為 rateLimited) | 否 |
| 非 SDK 已知類別 | unknown(kind unexpected,source:server;source 不得為 network,否則可能被判未執行) | 否 |

**先未知後確定不可覆蓋**:同一操作內任一次得 unknown,其後白名單碼仍為 unknown(`toBinaOpError` 之 `sawUnknown`).

**盤點指令**:`git grep -n "classifyBinaErr\|toBinaOpError\|sendBina" -- src`;`git grep -n "err\.message\|includes(" -- src`(應無以訊息判定者).

**測試**:`test/unit-classifyBinaErr.test.mjs`、`test/api-binaFakeMatrix.test.mjs`(站點×結果矩陣之不變式).

## R-READ 讀取重試

**規則**:讀取類一律 `callBinaRead`(3 次,間隔 200、400ms,每次重新呼叫);只重試上表「可重試」;失敗拋 `BinaOpError`,`binance.attempts`.回查內之查詢單次送出(`sendBina`),不套重試,以免拖長無保護時間.

**盤點指令**:`git grep -n "callBinaRead(" -- src`;`git grep -n "sendBina(" -- src`.

**站點判準**:對外查詢與列舉、閘、部位快照走 `callBinaRead`(已套);`reconcileBinaOrder`、`placeBinaProtect`、`cancelBinaSingle` 內之查詢刻意單次送出.

**測試**:`test/api-binaFakeRead.test.mjs` T01～T04、T43(假時鐘驗間隔).

## R-RECONCILE 回查狀態機

**規則**:`src/reconcileBinaOrder.mjs`.未知時先查再回報,只查不送.`seen`、`maxExecutedQty` 單調:查得量倒退回 `partial`(`executedQtyBackward`),不得判 0 成交;查單回應缺成交量視為查詢失敗;查得與本次不符(time 早於 tSign-2s、side、origQty 不同)維持 unknown(`identityMismatch`,已知有量者 `partial`);429/418 停止輪詢;到期:有成交量 `partial`,曾見存在 `unknown`,否則交 `judgeNotExecuted`.部位回應每列須有方向與有效數量(`shapePositions`),缺欄不得當 0.

**`judgeNotExecuted` 為 §9 二之單一分支**:須同時滿足窗後查無(送出時刻 ≥ tSign+recvWindow+1000)、`source==='network'`、部位讀得到且未變,才判 `notExecuted`(`confirmedBy:notFoundAfterWindow+positionUnchanged`).使用者若裁示乙(一律未知),只改此函數開頭.

**盤點指令**:`git grep -n "reconcileBinaOrder(\|judgeNotExecuted" -- src`(呼叫站:Market、MarketEntry).

**已知限制**:過窗查無非數學保證:已到閘道之單若排隊超過窗且當下部位未變會判錯(方案最弱假設).

**測試**:`test/api-binaFakeReconcile.test.mjs`(T08、T12、T47～T55,真實視窗約 8 秒,集中於本檔且並行);`test/api-binaFakeMarketEntry.test.mjs`.

## R-NORESEND 不重送進場單

**規則**:進場單(Market 之 newOrder、MarketEntry、現貨 BUY、OCO、OTOCO)每次呼叫至多送 1 次:市價單已成交後同 ID 重送會被接受而部位加倍(`live1:50-53`).同 ID 防線:同程序在途 Map(`src/binaInFlight.mjs`,Market〔含 MarketUnits〕與呼叫端給 ID 之 MarketEntry 共用,鍵為端點與實際進場 ID;狀態未知、部分成交不釋放)、送單前閘(查得任何狀態 `TDID_USED`/`ID_USED`,查詢失敗 `NOT_ENTERED{precheck}`/`NOT_EXECUTED{precheck}`).MarketEntry 之 `opt.clientOrderId` 給了而格式無效即拋(K3 之例外:靜默換 ID 使去重失效).跨程序去重本套件做不到,為呼叫端義務.

**盤點指令**:`git grep -n "restAPI\.newOrder\|orderListOco\|orderListOtoco" -- src`(皆不在迴圈內;站點:Market、MarketEntry、SpotMarket、SpotLimit).

**測試**:T07、T12、T22、T24、T25、T61、矩陣不變式②;變異 M19～M24.

## R-PROTECT 保護單同 ID 重送之前提

**規則**:`src/placeBinaProtect.mjs`.同 `clientAlgoId` 重送只在開啟中冪等;觸發成交後 ID 不佔位,重送會再建一張,孤單觸發即反向(測試端點).故未知後**依序排除已觸發才可重送**:①`openAlgoOrders` 有且相符 → placed;不符 → conflict;查詢失敗 → unknown(排除不了);②`queryAlgoOrder` 輪詢至多 2 秒:`TRIGGERING/TRIGGERED/FINISHED` → triggered,`CANCELED/EXPIRED/REJECTED` → notPlaced,`NEW` 而 open 無或其他值 → unknown;③`queryOrder(clientAlgoId)` 查得 → triggered,查詢失敗 → unknown;④部位以平倉方向帶號後小於 `minPos`(Market 為進場前部位＋成交量,PlaceProtection 為入口部位)或讀不到 → unknown;⑤才同 ID 重送.②③查得之單早於本次送出 2 秒以上者為前次舊單,視同未觀察到;無時間欄 → unknown.PlaceProtection 另於首送前排除同 ID 已觸發(`precheck`).成功回應須 `algoStatus:NEW` 且方向、類型、量、價相符,否則當 unknown.最多 3 送,間隔 600ms,單腳預算 20 秒;429/-1015 等 1000、2000ms;418 不再送;未知後白名單拒絕須 open 確認才 placed,否則 unknown.

止損 triggered 即不掛止盈.兩腳對應 outcome 為 `getProtectOutcome` 單一來源.**不自動平倉**(§9 一 A).

**盤點指令**:`git grep -n "placeBinaProtect(\|getProtectOutcome" -- src`(站點:Market、PlaceProtection).

**測試**:T16～T21、T46、T56～T60;變異 M25～M33.

## R-CANCEL 取消語意

**規則**:`src/cancelBinaSingle.mjs`.目標是這張單不再開啟;已不開啟不是錯誤但告知終局.-2011 → 查單(輪詢至多 2 秒)回終局;unknown → 查開啟清單:仍開啟以**交易所 ID** 重送(最多 3 送;client ID 可重用,用它重送可能撤到同 ID 新單;以 client ID 取消者,清單所見須早於本次取消,否則拋 unknown 不撤),不開啟查單回終局;定論不了拋 unknown.DELETE 回 200 須 `status:CANCELED` 且為目標單,否則當未知.`alreadyClosed` 只在查得終局為 true,`NOT_FOUND` 不設且 `positionChanged` 為 null.全撤:未知後查清單,空即成功帶 `inFlightUntil`,不空不重送(可能是並行流程剛掛之止損);限流不查不重送.ID 一律視為字串,不經數值轉換,BigInt 與非安全整數無效(K6).

**刻意擴充**:`TRIGGERING`、`TRIGGERED` 回傳時 `positionChanged:true`(§5.6 只列 FILLED、FINISHED、CANCELED 帶量;正在變動不得回 false);`PARTIALLY_FILLED`、`NEW` 仍在開啟中或落後,走拋錯.

**盤點指令**:`git grep -n "cancelBinaSingle(\|cancelBinaAll(\|parseCancelTarget" -- src`.

**測試**:`test/api-binaFakeCancel.test.mjs` T06、T26～T31、T69;變異 M53～M58.

## R-RESIDUAL 殘單判定

**規則**:`opBinaContractCancelResidualOrders` 依部位符號、腿量、腿齡與對腳判定,判不了不撤且回報;先列單後查部位;依字尾解析 `_SL`、`_TP`;opt 全部下傳.

| 條件(依序) | 處置 |
|---|---|
| 查部位失敗 | 整批不撤,拋 unknown(`POSITION_UNREAD`) |
| 任一腿齡 <10 秒或無時間欄 | `skipped:tooNew` |
| 部位連讀兩次(間隔 1 秒)皆 0 | 全撤(含兩腳俱在) |
| 兩次讀不同 | `skipped:positionChanging` |
| 部位反向(LONG 負、SHORT 正) | `skipped:reversedPosition` |
| 超過 2 筆、兩筆非一 SL 一 TP、同組 positionSide 不一、腿之方向或類型與字尾不符、腿量非正 | `skipped:anomalous` |
| 該 kind 腿量合計(同 positionSide 跨 tdid)大於 abs(部位) | `skipped:oversized` |
| 2 筆一 SL 一 TP | 不動 |
| 1 筆,對腳 FINISHED(普通單 FILLED)且量足 | 撤 |
| 1 筆,對腳量不足、查無、查詢失敗 | `skipped:partnerUnconfirmed` |
| 1 筆,對腳其他狀態 | `skipped:partnerStatus:<值>` |
| 撤單後部位不為 0、0 筆腿 | `unprotected` |
| 撤單後有腿而某 kind 合計少於部位 | `underProtected` |
| 撤單結果非 CANCELED(FILLED、FINISHED、NOT_FOUND 等) | `closedOtherwise`,不算撤到;失敗入 `failed`,不拋 |

**已知限制**:兩輪之間部位已歸 0 而留著之單仍可能觸發並反向;先列單後查部位非原子快照.呼叫端須定期呼叫.

**盤點指令**:`git grep -n "skipGroup\|residualDecision" -- src`.

**測試**:`test/api-binaFakeResidual.test.mjs` T32～T37、T44、T45、T65、T66;變異 M41～M52.

## R-INPUT 入口檢查與訊息

**規則**:依 `dspec/輸入參數之檢測機制.md`:檢測先於副作用(V17);訊息 `invalid <名稱>: must be <種類>`,不回顯值(V19、V20);必須參數無效即拋(K2);opt 非預期視為未給(K3,**刻意例外** `opBinaContractMarketEntry` 之 `opt.clientOrderId`:此鍵用於去重,靜默換 ID 使去重失效,無效即拋;`opBinaContractMarketUnits` 之 `opt.rule`、`opt.buffer`、`opt.maxNotional`(必給)、`opt.maxUnits`:影響下單數量或金額(dspec §11 視同安全相關 opt),給了而無效即拋、不改用預設,見 R-UNITS);數字類收數字與數字字串,判定通過即轉型、其後用轉換值(K4、K7;R-UNITS 之 `units`、上限、規則、緩衝已套);ID 視為字串(K6).`tdid` 合約 `^[.A-Z:/a-z0-9-]{1,30}$`,現貨 `^[A-Za-z0-9-]{1,30}$`,不含 `_`.

**歷史查詢起訖**(`opBinaContractListOrdersHistory`、`opBinaContractListTradesFilled`;單一判定 `src/checkTimeInput.mjs`):`timeStart`、`timeEnd` 必給(`undefined`、`null` 即拋);字串須通過 wsemi `istime`(存在之時間 `'YYYY-MM-DDTHH:mm:ss'`);非字串(`Date`、毫秒等)交注入之 `ott`;順序為:確認 `ott` 是函數 → 起訖之本檢測 → 呼叫 `ott` 轉毫秒 → 起須早於訖,皆在任何請求之前,兩函數同口徑;訊息 `invalid <名稱>: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`.字串通過 `istime` 即以原值查詢(以回測套件之 `ott`,年份 0000～0099 亦照原年份,檢測值即使用值);`ott` 解讀為無效之非字串值於任何請求前拋 `invalid timeStart: must be earlier than timeEnd`.測試:`test/api-binaFakeTimeRange.test.mjs`、`test/api-binaFakeHostTz.test.mjs`.

**盤點指令**:`git grep -n "throw new Error" -- src` 逐筆看訊息無 `${輸入}`;`git grep -n "checkTimeInput(" -- src`(History、Trades 各起、訖 2 處).

**刻意不套**:`opt.debug`(規格 K3 之 `debug` 由 §7 opt 解析函數統一實作,該函數未定案,規格為草案).

決定下單內容之設定與參數(位數、數量、價格、金額、門檻)之判定見 R-ORDERPARAM(K3 之例外).

## R-ORDERPARAM 下單參數於送單前嚴格判定

需求出處:排程第 1095 項(審計 EB-D1～EB-D5;主控裁示:交易數量屬寫入/資料範圍類,為 K3 之例外).

**規則**:

1. **R-ORDERPARAM-01 時點與處置**:決定下單內容之參數(位數、數量、價格、金額、數量與名義門檻)給了而無效即拒(不改用預設、不視為未給),一律於送出任何請求(含閘查詢、帳戶設定、標記價)之前判定;判定後只用轉換值(K4、K7).訊息 `invalid <名稱>: must be <種類>`,不回顯值.
2. **R-ORDERPARAM-02 位數**:`st.digPrice`、`st.digSpotQuantity`、`st.digContractQuantity` 與 `calcContractQuantity` 之 `digContractQuantity` 以 wsemi `iseint(v, { min: 0, max: 100 })` 判定,單一判定 `src/checkOrderParams.mjs` 之 `checkDigits`(範圍常數 `DIG_MIN`、`DIG_MAX`),訊息 `invalid <名稱>: must be an integer from 0 to 100`.**範圍之依據**:本套件 `getContractRule` 既有之界(0～100),即 wsemi `dig` 與 `toFixed` 可用之位數(與 wsemi `iseint` 之 `use: 'digits'`、`dig` 之 `idig` 所載範圍相同);超出者 `dig` 靜默改用 0 位(價格與數量被改為整數)、`padEnd`／`toFixed`／`BigInt` 拋原生錯誤.幣安之實際精度(合約交易規則之 `pricePrecision`、`quantityPrecision`;現貨 `baseAssetPrecision`、`quotePrecision` 為 8)較窄,0～100 內而超過交易所精度者由交易所以 -1111 拒(分類表白名單,確定未執行),非本套件靜默改變.
3. **R-ORDERPARAM-03 選填之門檻**:`opBinaContractMarket` 之 `st.uTrade`、`st.notional`、`st.quantityLow` 與 `calcContractQuantity` 之 `opt.quantityLow`、`opt.notional` 以 `readOptNum` 讀:未給(`undefined`、`null`、`''`;`''` 為本套件既有之「未設定」)不檢;給了須 `isenum`,否則拋 `invalid <名稱>: must be a valid number`;值 ≤ 0 沿用「不檢」.
4. **R-ORDERPARAM-04 金額與價格**:`opBinaContractMarket` 之 `uTrade` 取至 2 位小數後須 ≥ 0.01(`invalid uTrade: must be a number not less than 0.01 after rounding to 2 decimals`),否則定量必為 0 而失敗於帳戶設定之後;`calcContractQuantity` 之 `uTrade`、`price` 為 `isenum(v, { gt: 0 })`(不收 `'0x10'`、`Infinity`).
5. **R-ORDERPARAM-05 送單之數值為轉換值**:`opBinaContractPlaceProtection` 之 `quantity`、`priceStopLoss`、`priceTakeProfit` 經 `toPlainNum`:一般十進位寫法者與原輸入相同(字串去頭尾空白;數字之 String 為一般十進位者回原數字);帶正負號、科學記號、省略整數或小數部分者展開為一般十進位字串,十進位逐位搬移、不經浮點.`opBinaContractMarketEntry` 之 `qty` 以 `cdbl` 轉為數字後送出(既有),數字之指數形由 SDK(`@binance/common` 之 `normalizeScientificNumbers`,REST 請求一律套用)展開為一般十進位,不另轉;字串一律不經 SDK 展開,故收字串而原樣送出之站點須自行轉換.
6. **R-ORDERPARAM-06 送單後不以原生錯誤結束**:送單後之處理(成交量截位、價格格式化、估值)所用之位數皆已於送單前判定而不會拋;其餘失敗以可辨識之 outcome 回報(`BUY_UNPROTECTABLE`、`OCO_FAILED`、`ENTERED_*`、`ENTERED_PARTIAL_UNKNOWN`).

**盤點指令**:`git grep -n "isp0int" -- src`(應為 0);`git grep -n "get(st, 'dig" -- src`(皆包在 `checkDigits(` 內);`git grep -n "checkDigits(\|readOptNum(\|toPlainNum(" -- src`;`git grep -n "newOrder(\|newAlgoOrder(\|orderListOco(\|orderListOtoco(" -- src`(送單站點 6 處:SpotMarket 2、SpotLimit 1、Market 1、MarketEntry 1、placeBinaProtect 1).

**站點全集**(送單前後使用數量、價格、位數之處;2026-12-12 盤點):

| 站點 | 參數 | 判定或轉換 | 時點 | 狀態 |
|---|---|---|---|---|
| `opBinaSpotMarket` | `st.digPrice`、`st.digSpotQuantity` | `checkDigits` | 送單前 | 已套 |
| 同上 | 成交量截位 `truncQty(executedQty, digSpotQuantity)`、OCO 價 `dig(·, digPrice)` | 位數已於送單前判定,不拋;截位後為 0 ⇒ `BUY_UNPROTECTABLE` | 買入之後 | 已套(位數前置) |
| `opBinaSpotLimit` | `st.digPrice`、`st.digSpotQuantity` | `checkDigits` | 送單前 | 已套 |
| 同上 | 數量 `floor(q × 10^d) / 10^d` | 浮點截位 | 送單前 | 刻意不套(改之即改變有效輸入之下單內容,見已知限制 1) |
| `opBinaContractMarket` | `uTrade`、`st.uTrade`、`st.notional`、`st.quantityLow`、`st.digPrice`、`st.digContractQuantity` | `isenum`、`readOptNum`、≥ 0.01、`checkDigits` | 送任何請求前 | 已套 |
| 同上 | 止盈止損價 `dig(·, digPrice)`、數量 `calcContractQuantity` | 位數已判定;計算失敗 ⇒ `NOT_ENTERED{mark}`、`quantityInvalid` | 進場單前(帳戶設定之後) | 已套 |
| 同上 | 進場後之 `executedQty`、`minPos`、`uCost = dig(·, 2)` | 交易所之值,固定 2 位 | 進場之後 | 不適用(無使用者給之位數) |
| `opBinaContractMarketUnits` | `st.digPrice`(數量見 R-UNITS) | `checkDigits` | 送任何請求前 | 已套 |
| `calcContractQuantity` | `uTrade`、`price`、`digContractQuantity`、`opt.quantityLow`、`opt.notional` | `isenum{gt:0}`、`checkDigits`、`readOptNum` | — | 已套 |
| `getContractRule` | `st.digContractQuantity` | `checkDigits`(訊息與前相同) | 送任何請求前 | 已套 |
| `opBinaContractPlaceProtection` | `quantity`、`priceStopLoss`、`priceTakeProfit` | `isenum` > 0 → `toPlainNum` | 送單前 | 已套 |
| `opBinaContractMarketEntry` | `qty` | `isenum` > 0 → `cdbl(qty)`(數字;指數形由 SDK 展開) | 送單前 | 已套(既有,本輪未改;同類盤點以測試釘住) |
| `placeBinaProtect` | `quantity`、`triggerPrice` | 送出呼叫端之轉換值;同 ID 舊單以 `sameQty` 比對 | — | 不適用(呼叫端已轉換;無 `throw`,網路呼叫皆在 try 內) |
| `reconcileBinaOrder`、`readBinaLeg` | `origQty`、`executedQty` | 只比對 | 送單後 | 不適用(無 `throw`,網路呼叫皆在 try 內) |

**已知限制**:(1) `opBinaSpotLimit` 之數量以浮點截位,可能少 1 個步長(本輪不改);(2) `calcContractQuantity` 之數量字串由 `Number(k) / Number(D)` 格式化,位數逾約 15 時末位可能因浮點而不精確(既有;實務位數 ≤ 8);(3) 位數上界取 100 而非交易所之實際精度(見規則 2):位數大於交易所精度者,現貨市價於**買入成交之後**以超精度之數量或價格掛 OCO 而被交易所拒(`OCO_FAILED`,部位未受保護),合約市價之 `st.digPrice` 超精度者於**進場之後**掛止損止盈被拒(既有;修前亦然;交易所之拒係依其精度與跳動單位之規則推定,未連網實測;送單前無從得知各標的之精度而不連網);(4) `uTrade` 極大(約 ≥ 1.8e300)或標記價極小(小於 5e-9,定點換算為 0)時,定點換算溢位或除以 0,於標記價之後之定量失敗(`NOT_ENTERED{mark}`、`quantityInvalid`;`calcContractQuantity` 直接呼叫時拋原生 `RangeError`,本函數未匯出),不於送單前拒(既有;修前亦然).

**測試**:`test/unit-checkOrderParams.test.mjs`(位數之有效與無效全集、`readOptNum`、`toPlainNum` 對獨立之 BigInt oracle 隨機 4000 字串與 3000 數字、負號保留)、`test/unit-calcContractQuantity.test.mjs`(EB-D2、EB-D5、opt 門檻;有效位數 0～8 之口數對精確整數算式;0～1(含 1)之 `uTrade`、`notional` 照常計算與補量)、`test/api-binaFakeOrderParams.test.mjs`(EB-D1～EB-D4;MarketEntry 之指數形數量經 SDK 展開之依賴契約;以假伺服器記錄請求,無效即 0 次請求且訊息固定;有效值之下單內容;`uTrade` 恰等於 `st.uTrade` 不拒)、`test/unit-calcContractUnitsQuantity.test.mjs`(`getContractRule` 之位數訊息).

## R-UNITS 以單位數定量(合約進場)

需求出處:使用端(Gitea #177).

**規則**:

1. **R-UNITS-01 數量**:`opBinaContractMarketUnits` 之進場數量 = `units × q0(送單當下之標記價)`;`q0 = k × stepSize`,`k = max(⌈minQty ÷ stepSize⌉, ⌈minNotional × (1 + buffer) ÷ (標記價 × stepSize)⌉)`(步長之整數倍、不小於最小數量、名義不低於門檻之最小值,`k − 1` 必違反其一);送出之數量字串 = 該計算之 `quantityStr`(小數位數同 `stepSize`).
2. **R-UNITS-02 單一來源與載入**:`q0` 與數量字串一律由 `w-trade-backtest` 之 `calcBaseUnitQuantity` 求得,交易規則與緩衝之有效性與可計算性一律由其 `buildBaseUnitNotional(unit, 'opt')` 判定,本套件不另寫算式與同一判定.兩檔(`w-trade-backtest/src/calcBaseUnitQuantity.mjs`、`w-trade-backtest/src/buildBaseUnitNotional.mjs`)只在以單位數定量時才動態載入(`loadCalcBaseUnitQuantity`、`loadBuildBaseUnitNotional`,單一載入點 `src/calcContractUnitsQuantity.mjs`);載入失敗或預設匯出非函數即拋 `<函數名> unavailable: requires w-trade-backtest with src/<檔名>`(原錯在 `cause`),且不送任何請求;未以單位數定量之路徑(聚合入口、`opBinaContractMarket`、`calcContractQuantity`)不依賴兩檔.**打包檔**:`toolg/gDistRollup.mjs` 之 `external` 逐字列此兩個路徑,UMD 產物保留惰性之 `import()`、不內聯回測套件之碼,執行期取已安裝之檔(缺檔時同上拋錯、舊入口照常).
3. **R-UNITS-03 交易規則**:`opt.rule = { stepSize, minQty, minNotional, maxQty?, symbol? }`;未給(`undefined`、`null`)則 `getContractRule(st)`(`stepSize = 10^-st.digContractQuantity`、`minQty = st.quantityLow`、`minNotional = st.notional`,三者皆須給).自商品資訊取規則用 `getContractRuleFromSymbol`:`stepSize`、`minQty`、`maxQty`(有給時)取 `MARKET_LOT_SIZE`(市價單之數量規則),`minNotional` 取 `MIN_NOTIONAL.notional`,另帶 `symbol`;缺或無效即拋、不改取 `LOT_SIZE`.規則帶 `symbol` 者須等於 `st.symbol`(不符即拋、不送任何請求;未帶者照收).src 不寫死任何標的之數值.
4. **R-UNITS-04 檢測與上限**(皆於任何請求〔含閘、帳戶設定、標記價〕前;訊息 `invalid <名稱>: must be <種類>`,不回顯值;給了而無效即拋、不改用預設〔dspec §11:影響下單數量或金額之 opt〕):
   - `units`:有效整數(數字或數字字串,wsemi `iseint`,安全整數內)且 ≥ 1,轉為 Number(K4、K7;`'22.00'` 等整數值之數字字串依 §3.1 為有效).
   - `opt.maxNotional`:**必給**,有效數字(`isenum`)且 > 0,轉為 Number,無預設.`opt.maxUnits`:選填,有效整數且 ≥ 1;`units` 超過即拋.
   - `opt.rule`、`opt.buffer`:有效性與可計算性交 `buildBaseUnitNotional({ rule, buffer, units }, 'opt')`(訊息 `invalid opt.rule…`、`invalid opt.buffer: must be a non-negative number`、`invalid opt: step count k …`/`… quantity and notional must be finite numbers`;可計算性為回測套件之「以價格 1 試算」);緩衝未給(`undefined`、`null`)取 `BUFFER_DEFAULT`(0.1)並明傳.
   - 本套件另做之較嚴檢查:緩衝 ≤ `BUFFER_MAX`(1);`maxQty` 有效數字 > 0、`symbol` 非空字串(給了即檢);每單名目之下界 `units × minNotional × (1 + buffer) > maxNotional` 即拋;規則帶 `maxQty` 時最小合法數量之下界 `units × ⌈minQty ÷ stepSize⌉ × stepSize > maxQty` 即拋(最小合法數量由 `calcBaseUnitQuantity` 於名義門檻不起作用之價格求得,該試算失敗即拒);兩下界皆十進位精確比較,恰等於者不拒.
   - 由 st 轉成之規則與商品資訊之規則:欄位檢測由 `getContractRule`、`getContractRuleFromSymbol` 自做(`invalid st.<欄>`、`invalid symb.filters.<filter>.<欄>`),因 `buildBaseUnitNotional` 之訊息名稱只能為 `<name>.rule.<欄>`;其後仍交 `buildBaseUnitNotional` 判可計算性(訊息名稱為 `opt`).
   - 依標記價:計算失敗 ⇒ `NOT_ENTERED{mark}`、`entry.reason:'quantityInvalid'`;計畫名義 > `maxNotional` ⇒ `'notionalExceeded'`;數量 > 規則之 `maxQty` ⇒ `'quantityExceeded'`;皆不送進場單(後兩者同一價位下必再被拒,呼叫端勿自動重試);上限以標記價計,成交名義可能因滑價略高.
5. **R-UNITS-05 出場與其餘**:止損止盈之數量 = 實際成交量(不以掛單時之價格重算);不使用下單金額與 `st.uTrade`;流程、outcome、在途防護(與 Market 共用同一鍵)、請求序列(方法、路徑、參數、次序;數量以外)皆同 Market;`err.state.unit` 與回傳之 `unit` 記本次之定量資訊(`units`、`rule`、`buffer`、`maxNotional`、`maxUnits`、`k`、`q0`、`n0`、`quantityStr`、`notional`;皆為轉換值);回傳同 Market,`uTrade` 為計畫名義(數量 × 標記價,2 位小數;部分成交時仍為全量之計畫值),末尾另帶 `units`、`unit`;只支援雙向持倉(同 Market).
6. **R-UNITS-06 不影響依金額定量**:以單位數定量之加入不改 `opBinaContractMarket`、`calcContractQuantity`、`checkUTradeNotional` 之行為、回傳、請求與錯誤;其錯誤之 `state` 不帶 `unit`.(其後 R-ORDERPARAM 改了三者之參數判定與訊息,有效輸入之請求與回傳不變.)

**盤點指令**:`git grep -n "w-trade-backtest" -- src toolg`(src 只在 `src/calcContractUnitsQuantity.mjs` 之兩個動態 `import()`;toolg 只在 `gDistRollup.mjs` 之 external 兩列,兩者逐字相同);`git grep -n "runContractMarket" -- src`(呼叫端:Market、MarketUnits;內部用,不列入聚合入口).

**站點判準**:動態載入之路徑 ⊆ external 之列(測試以掃描斷言);判定交 `buildBaseUnitNotional`(已套:`opt.rule`、`opt.buffer`、可計算性);刻意不套:`getContractRule`、`getContractRuleFromSymbol` 之欄位檢測(訊息名稱,見 4).

**已知限制**:可計算性依回測套件之「以價格 1 試算」:於價格 1 不可計算而於實際價格可計算之極端規則(如步長小於約 `2.4e-15` 而最小名義價值 20)亦拒,與回測套件一致;由 st 轉成之規則不可計算時訊息名稱為 `opt`;`w-trade-backtest` 若日後於 `package.json` 加 `exports` 而不含 `src/` 之深層路徑,載入即失敗(由 R-UNITS-02 之錯誤揭露);相依為 `^1.1.71`,回測套件之次版或修補版改算法時線上數量隨之(與回測同步為本設計之目的,版本由全庫連動升版管理).

**打包之驗證**(改 `toolg/gDistRollup.mjs`、`src/calcContractUnitsQuantity.mjs` 之載入,或升 rollup／w-package-tools 時):以 `gDistRollup.mjs` 之複本(只改 `fdTar` 至 `./tmp/`)打包,於 `./tmp/` 建擺放(打包檔之複本＋不同狀態之 `node_modules/w-trade-backtest`),以 `require` 載入打包檔各跑一次依金額與依單位數定量:包裝檔(記 `import.meta.url` 且改其結果)⇒ 新入口之結果隨之;缺檔、無預設匯出 ⇒ 新入口拋 unavailable 且請求 0 次、舊入口照常.作法與 2026-11-18 之結果見 `sgud/exp/experience.md`.

**測試**:`test/unit-calcContractUnitsQuantity.test.mjs`(對照表十列、獨立之整數算式〔對照表、邊界價、隨機 2000 組〕、預設緩衝與文件同源、數量字串與既有格式化相同、兩個規則轉換、判定與訊息 = `buildBaseUnitNotional`、緩衝 ≤ 1、`maxQty`／`symbol`、`units`／上限之數字字串與轉換、上限之下界之精確比較、載入之函數即已安裝之檔、動態載入路徑 ⊆ external)、`test/api-binaFakeMarketUnits.test.mjs`(成功路徑多空、數字字串之輸入、兩入口之請求序列相同、對照表十列與隨機標記價之送出數量、每單名目與單位數與單筆數量之上限〔送單前之下界與標記價後之比較〕、規則與標的之綁定、商品資訊之端到端、出場數量、部分成交、`opt.rule` 與 `opt.buffer`、不用 `st.uTrade`、檢測先於請求、計算失敗、帳戶設定後之失敗、時限、在途共用之三種次序)、`test/api-binaFakeNoBaseUnit.test.mjs`(子行程以解析鉤子擋下或包裝兩檔:依金額定量照常、依單位數定量拋明確之錯誤且請求 0 次、預設緩衝明傳)、`test/api-binaFakeMatrix.test.mjs`(MarketUnits 之 15 站 × 28 結果)、`test/api-binaFakeClient.test.mjs` T64(MarketUnits 列入全部操作).

## R-TRACE 觀察回調

**規則**:計時器相關函數依 `dspec/計時器相關函數之觀察回調與測試.md` 提供 `opt.onTrace`,一律 `wsemi/src/getTrace.mjs`.事件:`attempt`、`retry`、`giveUp`、`reconcileQuery`、`reconcileDone`、`protectSend`、`protectDone`、`cancelSend`、`cancelDone`、`residualDecision`;欄位只放原始值.

**盤點指令**:`git grep -n "getTrace(" -- src`.

**站點**:`callBinaRead`、`reconcileBinaOrder`、`placeBinaProtect`、`cancelBinaSingle`、`cancelBinaAll`、Residual(已套).

**測試**:T43(假時鐘驗間隔;五種回調案:未傳、紀錄器、拋錯、回傳 rejection、非函數).

## R-DATE 日期與時間處理

**規則**(使用者 2026-12-03 裁示:自有套件之日期處理優先用 wsemi 之日期函數;跨套件規格〈自有套件之共用依賴宣告〉):

1. 曆法運算(加減日、月、年,月末日,起訖列舉,日期之存在判定)一律用 wsemi 之日期函數,不自寫、不以 dayjs 之 `add`、`subtract` 計算.
2. 本套件**不自留時間函數**:`ott`、`nowTpeStr`、`nowTpeStrp` 一律取 `w-trade-backtest/src/ott.mjs`(三份同類函數之唯一實作,跨套件原則 18);相依下限 `^1.1.71`、wsemi `^1.9.99`.使用端之範例腳本(`g_*.mjs`)、測試與測試輔助同取之;`src/` 之下單與查詢函數不匯入任何時間函數,只用呼叫端注入之 `ott`.
3. `src/` 不匯入 dayjs;`package.json` 不宣告 dayjs(由 wsemi 提供).
4. 對外函數之時刻解讀與格式化以呼叫端注入之 `ott` 為準,不以本套件之時鐘或函數覆蓋.
5. 經過時間與時間戳(逾時、視窗、腿齡、7 天查詢窗、訂單 ID 之時間戳)以毫秒值(`performance.now()`、`Date.now()`)計,非曆法運算,不適用 1.
6. 回傳之時間字串欄(下單類之 `timeStart`、`time`,History 與 Trades 之 `timeStr`)一律經 `src/formatBinaTime.mjs`(單一判定,各入口一致):交易所欄位非大於 0 之毫秒數(數字或數字字串)即 `''`,`ott` 得 `'Invalid Date'` 亦 `''`;不得直接 `ott(get(回應, 欄, ''))`(缺欄成 `'Invalid Date'`、`null` 成呼叫當下之時間).下單類之 `ott` 拋錯仍留空並(Market)記 `notes`.數字欄(`time`、`updateTime`)維持原值(缺欄 0).

**盤點指令**:

```
git grep -n "dayjs" -- src                                   # 應無
git grep -n "ott\.mjs" -- src test toolg g_*.mjs             # import 一律為 'w-trade-backtest/src/ott.mjs'(test/tools/ottNowRunner.mjs 之第二引數除外)
git ls-files src/ott.mjs                                     # 應無
git grep -n "\.subtract(\|\.startOf(\|\.endOf(\|setDate(\|setUTCDate(\|setMonth(\|setUTCMonth(\|Date\.UTC(\|\.add([^)]*'\(day\|week\|month\|year\)" -- src test   # 應無
git grep -n "\.format('Y\|ott(" -- src                       # 注入 ott 之站點全集(格式化只在 src/formatBinaTime.mjs)
git grep -n "formatBinaTime(" -- src                         # 呼叫端 5 處: Market、SpotMarket、SpotLimit、History、Trades
```

**站點全集**:

| 站點 | 用途 | 判定 |
|---|---|---|
| `w-trade-backtest/src/ott.mjs` 之 `nowTpeStr`、`nowTpeStrp`(`g_contract_market_*.mjs` 之 tdid、連外測試) | 台北現在字串 | 已套(不自留) |
| `test/tools/getRecentRange.mjs`(`test/api-binaDemoQuery.test.mjs` 之查詢區間) | 現在往前 N 日 | 已套(`addDay`) |
| `g_*.mjs` 5 檔、`test/` 之 `ott` 匯入 | 台北時區之時間函數 | 已套(取回測套件) |
| `opBinaContractListOrdersHistory`、`opBinaContractListTradesFilled` 之 `ott(timeStart).valueOf()`、`ott(timeEnd).valueOf()` | 注入之時間函數 | 刻意不套(規則 4);起訖之字串輸入先經 `checkTimeInput`(規則 1,見 R-INPUT) |
| `opBinaContractMarket`(MarketUnits 同)、`opBinaSpotMarket`、`opBinaSpotLimit` 之時間欄,History、Trades 之 `timeStr` | 回傳之時間字串 | 已套(規則 6,`formatBinaTime`) |
| `opBinaContractListOrders`、`QueryOrderInfo`、`QueryOrderByClientId`、取消類回傳之交易所原欄位 | 原樣轉交 | 刻意不套(不加工) |
| `performance.now()`、`Date.now()` 各站,History 與 Trades 之 7 天窗 | 經過時間、時間戳、交易所之窗長 | 刻意不套(規則 5) |

**主機時區**:以回測套件之 `ott` 時,查詢起訖、`timeStr` 與下單回傳之時間欄不隨主機時區(`test/api-binaFakeHostTz.test.mjs`);`ott` 衍生運算(`add`、`startOf` 等)之 dayjs 限制寫於回測套件 README 與 JSDoc,本套件不做衍生運算.

**測試**:`test/api-binaFakeHostTz.test.mjs`(六個主機時區以子行程 `env.TZ` 指定並斷言 `getTimezoneOffset()`,於本機假伺服器上:History、Trades 送出之起訖〔字串、毫秒、Date,含各主機空窗內之時刻與年份 0099〕、回傳之 `timeStr`、Market 與現貨下單回傳之時間欄、不存在之日期與未給 `timeEnd` 之拒絕且請求 0 次;子行程 `test/tools/hostTzRun.mjs`)、`test/unit-ott.test.mjs`(回測套件之現在字串之依賴契約:七個主機時區各 11 個固定瞬時;`getRecentRange` 之閏年、平年、跨年、0 日、400 日、年份 0099、無效輸入拋錯)、`test/api-binaFakeRespTime.test.mjs`(規則 6:四個下單函數、History 之普通單與 algo 單、Trades × 缺欄、`null`、`0`、`'0'`、負值、空字串、非數值、布林、物件、陣列、超界、毫秒、毫秒字串).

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

## 破壞性變更紀錄

見 README〈Breaking changes〉與〈呼叫端義務〉(2026-11-03 bf297).
