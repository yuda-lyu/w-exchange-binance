# 規則帳本:請求、錯誤分類、讀取與觀察回調

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

## R-CLIENT 統一 client

**規則**:全部幣安請求之 client 只由 `src/getBinaClient.mjs` 之 `getBinaClient`(合約)、`getBinaSpotClient`(現貨)建立;固定 `timeout: BINA_TIMEOUT_MS(3000,暫定,單一常數)`、`retries: 0`、`backoff: 0`;每個簽章請求顯式傳 `recvWindow`(`BINA_RECV_WINDOW_MS` 5000).

**理由**:SDK 預設 1 秒逾時,GET/DELETE 沿用舊時間戳重送(得 -1021);`retries:N` 是總次數且耗盡時拋無類別 `Error`.重試交本套件,每次重新呼叫即重新簽章.另固定 `httpsAgent: new https.Agent({ keepAlive: false })`:SDK 預設每請求新建 keep-alive Agent 且不銷毀,閒置連線累積;共用連線又會多出「閒置被對方關閉」之未知結果,故維持每請求新連線、回應後即關.此設定只在 axios 之 Node 版有作用,故 `toolg/gDistRollup.mjs` 一律 `runin: 'nodejs'`(未給者打包檔內嵌瀏覽器版而走 `fetch`;盤點 `git grep -n "runin" -- toolg`,應 1).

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
| Residual | 轉呼叫上列,各子操作收本次讀得之端點與回調(R-STRICTOPT 規則 2) | 帶 | 已套 |
| SpotMarket | newOrder、orderListOco | 帶 | 已套 |
| SpotLimit | orderListOtoco | 帶 | 已套 |

**測試**:`test/api-binaFakeClient.test.mjs`(recvWindow)、`test/api-binaFakeRead.test.mjs`(T01～T04)、T39 變異 M39.

## R-FAILCLOSED 入口 fail-closed

**規則**:任何請求之前擋下:`basePath` 空或非網址、金鑰空、用到 symbol 者 symbol 空;`forTest` 為 true 而 basePath 之主機為正式端點(主機小寫並去尾隨點,以 SDK 匯出常數比對,另含 `fapi\d*.binance.com`、`api\d*.binance.com`);`axios.defaults.baseURL` 非空(全域設定會蓋過 basePath,`@binance/common/dist/index.mjs` 之 `httpRequestFunction`(2.5.7 為第 314 行,以 `globalAxios.defaults?.baseURL` 搜尋該處)).`forTest` 判定順序 `opt.forceTest` > `st.forTestAll` > `st.binance.forTest`:未給(`undefined`、`null`)才往下一層取,三層皆未給預設 true;三層各自檢測,**給了而非布林即拋**(`invalid opt.forceTest: must be a boolean`、`invalid st.forTestAll: must be a boolean`、`invalid st.binance.forTest: must be a boolean`),較高層有效時較低層無效亦拋(設定錯誤及早揭露);檢測先於本條其餘各項(排程第 1644 項,見 R-STRICTOPT).

**盤點指令**:`git grep -n "getBinaClient\|getBinaSpotClient" -- src`(每支對外操作恰 1 處,Residual 另由子操作檢查;MarketUnits 經 `runContractMarket` 與 Market 共用同 1 處).

**站點全集**:全部 19 支對外操作(含 MarketUnits);`useSymbol:false` 者為 MarketEntry、QuerySymbol、QueryAccount(以參數或無需 symbol),QueryOrderByClientId 於給 `opt.symbol` 時.

**測試**:`test/api-binaFakeClient.test.mjs` T64(全部操作參數化,請求 0 次)、T42、T65(端點旗標三層 × 12 種非布林值 × 19 支操作;較低層無效而較高層有效;讀取即拋錯;三層各 5 種值之 125 種組合)、V4(`opt` 本身非一般物件,見 R-STRICTOPT).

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

## R-TRACE 觀察回調

**規則**:計時器相關函數依 `dspec/計時器相關函數之觀察回調與測試.md` 提供 `opt.onTrace`,一律 `wsemi/src/getTrace.mjs`.事件:`attempt`、`retry`、`giveUp`、`reconcileQuery`、`reconcileDone`、`protectSend`、`protectDone`、`cancelSend`、`cancelDone`、`residualDecision`;欄位只放原始值.

**盤點指令**:`git grep -n "getTrace(" -- src`.

**站點**:`callBinaRead`、`reconcileBinaOrder`、`placeBinaProtect`、`cancelBinaSingle`、`cancelBinaAll`、Residual(已套).

**測試**:T43(假時鐘驗間隔;五種回調案:未傳、紀錄器、拋錯、回傳 rejection、非函數).
