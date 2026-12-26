# 規則帳本:日期與時間

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

## R-DATE 日期與時間處理

**規則**(使用者 2026-12-03 裁示:自有套件之日期處理優先用 wsemi 之日期函數;跨套件規格〈自有套件之共用依賴宣告〉):

1. 曆法運算(加減日、月、年,月末日,起訖列舉,日期之存在判定)一律用 wsemi 之日期函數,不自寫、不以 dayjs 之 `add`、`subtract` 計算.
2. 本套件**不自留時間函數**:`ott`、`nowTpeStr`、`nowTpeStrp` 一律取 `w-trade-backtest/src/ott.mjs`(三份同類函數之唯一實作,跨套件原則 18);相依下限 `^1.1.71`、wsemi `^1.9.99`.使用端之範例腳本(`g_*.mjs`)、測試與測試輔助同取之;`src/` 之下單與查詢函數不匯入任何時間函數,只用呼叫端注入之 `ott`.
3. `src/` 不匯入 dayjs;`package.json` 不宣告 dayjs(由 wsemi 提供).
4. 對外函數之時刻解讀與格式化以呼叫端注入之 `ott` 為準,不以本套件之時鐘或函數覆蓋.
5. 經過時間與時間戳(逾時、視窗、腿齡、7 天查詢窗、訂單 ID 之時間戳)以毫秒值(`performance.now()`、`Date.now()`)計,非曆法運算,不適用 1.
6. 回傳之時間字串欄(下單類之 `timeStart`、`time`,History 與 Trades 之 `timeStr`)一律經 `src/formatBinaTime.mjs`(單一判定,各入口一致):交易所欄位非大於 0 之毫秒數(數字或十進位之數字字串,`isenum(v, { gt: 0 })`;`'0x10'` 等寫法不收)即 `''`,`ott` 得 `'Invalid Date'` 亦 `''`;不得直接 `ott(get(回應, 欄, ''))`(缺欄成 `'Invalid Date'`、`null` 成呼叫當下之時間).下單類之 `ott` 拋錯仍留空並(Market)記 `notes`.數字欄(`time`、`updateTime`)維持原值(缺欄 0).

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

**測試**:`test/api-binaFakeHostTz.test.mjs`(六個主機時區以子行程 `env.TZ` 指定並斷言 `getTimezoneOffset()`,於本機假伺服器上:History、Trades 送出之起訖〔字串、毫秒、Date,含各主機空窗內之時刻與年份 0099〕、回傳之 `timeStr`、Market 與現貨下單回傳之時間欄、不存在之日期與未給 `timeEnd` 之拒絕且請求 0 次;子行程 `test/tools/hostTzRun.mjs`)、`test/unit-ott.test.mjs`(回測套件之現在字串之依賴契約:七個主機時區各 11 個固定瞬時;`getRecentRange` 之閏年、平年、跨年、0 日、400 日、年份 0099、無效輸入拋錯)、`test/api-binaFakeRespTime.test.mjs`(規則 6:四個下單函數、History 之普通單與 algo 單、Trades × 缺欄、`null`、`0`、`'0'`、負值、空字串、非數值、十六與八與二進位寫法之字串、布林、物件、陣列、超界、毫秒、毫秒字串).
