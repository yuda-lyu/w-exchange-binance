# w-exchange-binance
A wrapper for binance.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-exchange-binance.svg?style=flat)](https://npmjs.org/package/w-exchange-binance) 
[![license](https://img.shields.io/npm/l/w-exchange-binance.svg?style=flat)](https://npmjs.org/package/w-exchange-binance) 
[![npm download](https://img.shields.io/npm/dt/w-exchange-binance.svg)](https://npmjs.org/package/w-exchange-binance) 
[![npm download](https://img.shields.io/npm/dm/w-exchange-binance.svg)](https://npmjs.org/package/w-exchange-binance) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-exchange-binance.svg)](https://www.jsdelivr.com/package/npm/w-exchange-binance)

## 定位

幣安合約下單、取消、查詢與現貨買入下單之操作封裝

## 何時用 / 不適用

- 適用:程式化在幣安合約市價進場並掛止損止盈(依金額或依單位數定量),或現貨買入並掛止盈止損(現貨未實測)
- 適用:查詢合約之商品、帳戶、持倉與訂單,列舉掛單、歷史訂單與成交
- 適用:取消合約之普通單與 algo 單、清除殘留單;合約下單失敗時須能分辨「確定未執行」與「狀態未知」
- 不適用:下載幣安公開行情(K 線、資金費率),請用 w-dwdata-binance
- 不適用:回測與策略計算,請用 w-trade-backtest
- 不適用:保護單無法確認時自動平倉(本套件只回報狀態,須由呼叫端接手)
- 不適用:幣安以外之交易所

## API 一覽
<!-- wpt:api:start files=WExchangeBinance.mjs,calcContractUnitsQuantity.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WExchangeBinance.opBinaSpotMarket | st, ott, tdid, uTrade, rTakeProfit, rStopLoss, [opt] | 現貨市價買入後掛止盈止損(OCO) |
| WExchangeBinance.opBinaSpotLimit | st, ott, tdid, price, uTrade, rTakeProfit, rStopLoss, [opt] | 現貨限價買入並帶止盈止損(OTOCO) |
| WExchangeBinance.opBinaContractMarket | st, ott, mode, tdid, uTrade, rTakeProfit, rStopLoss, [opt] | 合約市價進場並掛止損止盈, 全程皆成才回傳, 其餘一律拋BinaOpError |
| WExchangeBinance.opBinaContractMarketUnits | st, ott, mode, tdid, units, rTakeProfit, rStopLoss, opt | 合約市價進場並掛止損止盈, 依單位數定量; 除定量方式外, 流程、失敗之err.outcome、err.execState、err.state與呼叫端義務皆同opBinaContractMarket(錯誤訊息之字首為opBinaContractMarketUnits) |
| WExchangeBinance.opBinaContractMarketEntry | st, SYMBOL, side, positionSide, qty, [opt] | 下純市價單 (newOrder wrapper). 不含 TP/SL ─ 若要 entry+TP+SL 一包, 用 opBinaContractMarket. |
| WExchangeBinance.opBinaContractPlaceProtection | st, tdid, mode, quantity, priceStopLoss, priceTakeProfit, [opt] | 依部位補掛止損止盈, 不自動平倉時呼叫端用以接手ENTERED類outcome |
| WExchangeBinance.opBinaContractQuerySymbolInfor | st, SYMBOL, [opt] | 查商品資訊, 讀取失敗拋BinaOpError(err.execState、err.binance.attempts) |
| WExchangeBinance.opBinaContractQueryAccountInfor | st, [opt] | 查帳戶資訊, 讀取失敗拋BinaOpError(err.execState、err.binance.attempts) |
| WExchangeBinance.opBinaContractQueryPositionInfor | st, [opt] | 查 settings.symbol 的持倉詳細資料 (走 /fapi/v3/positionRisk = positionInformationV3). |
| WExchangeBinance.opBinaContractQueryOrderInfo | st, o, [opt] | 查進場與止損止盈三腳之實際狀態, 整體不拋錯(設定無效仍拋), 各腳以結果物件承載錯誤 |
| WExchangeBinance.opBinaContractQueryOrderByClientId | st, ids, [opt] | 以自訂ID查單, 供下單狀態未知時回查. 查詢結果以結果物件承載, 不因查無或網路失敗而拋錯(設定無效仍拋) |
| WExchangeBinance.opBinaContractListOrders | st, [opt] | 列當前未成交單(普通單與algo單), 讀取失敗拋BinaOpError(err.execState、err.binance.attempts) |
| WExchangeBinance.opBinaContractCancelOrder | st, orderId, [opt] | 取消普通單: 目標是這張單不再開啟, 已不開啟不是錯誤, 但要告知實際終局 |
| WExchangeBinance.opBinaContractCancelAlgoOrder | st, algoId, [opt] | 取消algo單(止損止盈): 目標是這張單不再開啟, 已不開啟不是錯誤, 但要告知實際終局 |
| WExchangeBinance.opBinaContractCancelAllOrder | st, [opt] | 撤該SYMBOL所有「普通單」(走 /fapi/v1/order 路徑、NEW狀態的非algo單). |
| WExchangeBinance.opBinaContractCancelAllAlgoOrder | st, [opt] | 撤該SYMBOL所有「algo單」(走 /fapi/v1/algoOrder 路徑, 即2025-12-09起 TP/SL 條件單必走的路). |
| WExchangeBinance.opBinaContractCancelResidualOrders | st, [opt] | 清殘單: 依部位符號、腿量、腿齡與對腳判定, 判不了不撤且回報, 不吞錯 |
| loadCalcBaseUnitQuantity |  | 載入w-trade-backtest之calcBaseUnitQuantity(依單位數計算數量), 供須在同步段內定量之呼叫端先載入一次再同步使用 |
| loadBuildBaseUnitNotional |  | 載入w-trade-backtest之buildBaseUnitNotional(交易規則、緩衝、單位數之有效性與可計算性之判定), 供checkContractRuleBuffer之用 |
| checkContractUnits | units, [name] | 檢測單位數: 有效整數(數字或數字字串, wsemi之iseint判定, 限安全整數)且大於等於1, 通過即轉為Number後使用; 無效即拋(訊息不回顯值) |
| checkContractMaxNotional | v, [name] | 檢測每單名目之上限: 必給, 有效數字(數字或數字字串)且大於0, 通過即轉為Number後使用; 未給或無效即拋(不給預設值) |
| checkContractMaxUnits | v, [name] | 檢測單位數之上限: undefined或null回null(不檢); 給了須為有效整數(數字或數字字串)且大於等於1, 通過即轉為Number後使用, 無效即拋(不視為未給) |
| checkContractRuleBuffer | buildBaseUnitNotional, rule, buffer, units, [name] | 檢測交易規則與緩衝: 有效性與可計算性交w-trade-backtest之buildBaseUnitNotional({ rule, buffer, units }, name)判定(訊息之名稱為name, 如invalid opt.rule.stepSize、invalid opt.buffer、invalid opt: step count k…), 本函數不另寫同一判定; |
| checkContractBounds | calcBaseUnitQuantity, rule, buffer, units, maxNotional | 與價格無關之上限之下界(送單前): 對任何價格, 每單位之名義 ≥ minNotional×(1+buffer)、數量 ≥ ⌈minQty÷stepSize⌉×stepSize |
| getContractRule | st | 由設定物件取合約之交易規則, 供以單位數定量之用 |
| getContractRuleFromSymbol | symb | 由交易所之商品資訊(opBinaContractQuerySymbolInfor之回傳)取市價單之交易規則, 供以單位數定量之用 |
| getSymbolRuleFromContractInfor | symb | 由交易所之商品資訊(opBinaContractQuerySymbolInfor之回傳)取opt.symbolRule(opBinaContractMarket與opBinaContractMarketUnits之選項: 送出之數量與價格依交易所之步長與跳動單位取位), 純函數(不請求) |
| calcContractUnitsQuantity | price, rule, [opt] | 以單位數計算合約下單數量: 數量 = units × 基礎單位數量q0(price) |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-exchange-binance
```

#### Example
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-exchange-binance/blob/master/g.mjs)]
```alias
import getSettings from './src/getSettings.mjs'
import webina from './src/WExchangeBinance.mjs'

let st = getSettings()

let main = async() => {

    let res = await webina.opBinaContractListOrders(st)
    console.log('res', res)
    // res [
    //   {
    //     //algo 原生欄位
    //     algoId: 1000000097809196,
    //     clientAlgoId: 'tdid-20251206194325-Zqaa49_SL',
    //     algoType: 'CONDITIONAL',
    //     orderType: 'STOP_MARKET',
    //     symbol: 'ETHUSDT',
    //     side: 'SELL',
    //     positionSide: 'LONG',
    //     timeInForce: 'GTC',
    //     quantity: '0.014',
    //     algoStatus: 'NEW',
    //     actualOrderId: '',
    //     actualPrice: '0.00000',
    //     triggerPrice: '1469.50',
    //     price: '0.00',
    //     icebergQuantity: null,
    //     tpOrderType: '',
    //     selfTradePreventionMode: 'EXPIRE_MAKER',
    //     workingType: 'MARK_PRICE',
    //     priceMatch: 'NONE',
    //     closePosition: false,
    //     priceProtect: false,
    //     reduceOnly: true,
    //     createTime: 1765021407346,
    //     updateTime: 1765021407346,
    //     triggerTime: 0,
    //     goodTillDate: 0,
    //     //mirror 對齊普通單欄位 + isAlgo 旗標 (見 opBinaContractListOrders)
    //     orderId: '1000000097809196', //= cstr(algoId)
    //     clientOrderId: 'tdid-20251206194325-Zqaa49_SL',
    //     status: 'NEW', //= algoStatus
    //     type: 'STOP_MARKET', //= orderType
    //     stopPrice: '1469.50', //= triggerPrice
    //     isAlgo: true
    //   },
    //   {
    //     //第二筆為 TP, 結構同上, 差異欄位:
    //     algoId: 1000000097809210,
    //     clientAlgoId: 'tdid-20251206194325-Zqaa49_TP',
    //     orderType: 'TAKE_PROFIT_MARKET',
    //     triggerPrice: '1670.59',
    //     type: 'TAKE_PROFIT_MARKET', //= orderType
    //     stopPrice: '1670.59', //= triggerPrice
    //     isAlgo: true
    //     //...其餘欄位同上
    //   }
    // ]

}
await main()
    .catch((err) => {
        console.log(err)
    })
```

## 用法


下列範例只做下單數量之計算,不需金鑰與網路.實際下單與查詢須有幣安 API 金鑰並可連網,設定檔格式見 `settings.example.json`,呼叫方式見上方 Example 與〈以單位數定量〉.

```js
import calcContractUnitsQuantity, { getContractRule } from 'w-exchange-binance/src/calcContractUnitsQuantity.mjs'

async function test() {

    //由設定物件取合約交易規則
    let st = { symbol: 'ETHUSDT', digContractQuantity: 3, quantityLow: 0.001, notional: 20 }
    let rule = getContractRule(st)
    console.log(rule)

    //標記價2000、下3單位之數量
    let r = await calcContractUnitsQuantity(2000, rule, { units: 3 })
    console.log(r)

}
test()
    .catch((err) => {
        console.log(err)
    })
```

## 時間函數 `ott`

下單與歷史查詢之函數以參數 `ott` 接收時間函數(解讀時間輸入、格式化回傳之台北時間字串).本套件不附實作,用 `w-trade-backtest`(≥ 1.1.71,已列為相依)之 `src/ott.mjs`(`ott`、`nowTpeStr`、`nowTpeStrp`、`buildOtt`):

```alias
import ott, { nowTpeStrp } from 'w-trade-backtest/src/ott.mjs'
```

其輸入解讀、`valueOf()` 與 `format()` 之時間欄不隨主機時區(`offsetName()` 取主機時區之名稱;`add`、`startOf` 等衍生運算另有 dayjs 限制,全文見該套件 README).

## Breaking changes

本版改寫逾時、重試與下單狀態未知之處理,不留相容層.`package.json` 之版本由發布流程決定;以下皆須依賴方配合(表末二列屬版本晚於 1.0.109 者,其前一列屬 1.0.108 之後之版本,再前六列屬 1.0.105 之後之版本).

| 變更 | 舊 | 新 | 依賴方動作 |
|---|---|---|---|
| Market 失敗 | `err.resEntry`/`resSl`/`resTp` | `err.outcome`、`err.state`、`err.execState` | 改依 `outcome` 分流;**`ENTRY_UNKNOWN` 不得重下**;`ENTERED_*` 自行決定補掛(`opBinaContractPlaceProtection`)、平倉 |
| Market 同 tdid | 重複進場 | `TDID_USED`、`TDID_IN_FLIGHT`(`execState:'unknown'`、`state.sentThisCall:false`:本次未送單,前次可能已成交,不得換新 ID 重下) | 每筆 tdid 全域唯一;查得 0 成交終局者再呼叫亦得 `TDID_USED`,須換新 |
| tdid 字元 | 伺服器擋 36 字元 | 本機擋 30 字元,**不得含 `_`**,只收 `A-Z a-z 0-9 . : / -` | 檢查產生規則(`tdid-<14>-<6>` 為 26 字元,可) |
| Market `quantity`、`uTradeReal` | 下單量、估值 | 實際成交量與其估值;另加 `notes` | 通常相同;`priceStart` 仍為標記價 |
| 取消回傳 | SDK 原樣;-2011 拋 | `{ state, alreadyClosed, positionChanged, executedQty, res }`;-2011 不再拋;另可傳 `{ clientOrderId }`、`{ clientAlgoId }`;`NOT_FOUND` 時 `positionChanged` 為 `null`(未驗部位) | 判 `state`、`positionChanged` |
| CancelAll、CancelAllAlgo | SDK 原樣;SDK 自動重送 | `{ state, remaining, inFlightUntil, res }`;未知且清單不空時拋且不重送 | 處理 `err.state.remaining` |
| CancelResidual 回傳 | 陣列 | `{ cancelled, closedOtherwise, skipped, failed, unprotected, underProtected }`;兩腳俱在而部位 0 也撤;後兩者依撤單後之剩餘腿計算 | 改取欄位;處理 `failed`、`skipped`、`unprotected`、`underProtected`;**定期呼叫** |
| QueryOrderInfo | `{ error }` | 每腳 `{ found:true, ... }` 或 `{ found:false, errKind, code, msg }`;可只給 `tdid` | 改判 `found`、`errKind`;`NOT_OBSERVED` 不是未執行 |
| MarketEntry | 無 ID;SDK 例外 | 帶 ID(`opt.clientOrderId`,未給自產;**給了而格式無效即拋**,不靜默換 ID);`outcome`(`NOT_EXECUTED`、`UNKNOWN`、`PARTIAL_UNKNOWN`、`ID_USED`);`err.state.clientOrderId`;送單前多查部位(讀不到照送,回查判不了未執行) | 平倉前查部位;傳穩定 ID |
| 錯誤類別 | SDK 類別;三次逾時為無類別 `Error` | 一律 `BinaOpError`,帶 `execState`、`binance`;原錯在 `cause` | 改判 `execState`,勿再比對訊息 |
| 成交明細之手續費幣別 | `opBinaContractListTradesFilled` 於交易所回 `null` 時原樣回 `null`(僅缺欄時為 `''`) | `commissionAsset` 恆為字串,`null` 與缺欄皆回 `''`(SDK 升版後之空值防護) | 勿以 `null` 判定 |
| 歷史單 | algo 之 `executedQty` 恆 0;tdid 依第一個 `_` 切分 | algo 之 `executedQty` 取 `actualQty`;依字尾解析 | 檢查有無依賴舊值 |
| 參數訊息 | 回顯輸入值 | `invalid <名稱>: must be ...`,不回顯值 | 勿比對舊訊息;`uTrade` 等改以有效數字判定(不收 `Infinity`、`'0x10'`) |
| 設定 | 空 `basePath` 回落正式 | 空值、未設金鑰即拋;`forTest` 配正式端點即拋;`axios.defaults.baseURL` 非空即拋;`CancelAlgoOrder` 另須 `st.symbol` | settings 明設 `basePath`、`basePathTest`;宿主不得設全域 baseURL |
| 現貨 | 無 tdid、一律正式、無 forTest | `opBinaSpotMarket(st, ott, tdid, uTrade, ...)`、`opBinaSpotLimit(st, ott, tdid, price, uTrade, ...)`;依 forTest,預設測試端點;新設定鍵 `binance.basePathSpot`、`basePathSpotTest`、`apiSpotTest`;失敗帶 `outcome`(`BUY_FAILED`、`BUY_ZERO_FILL`、`BUY_UNPROTECTABLE`、`OCO_FAILED`、`OTOCO_FAILED`),零成交改拋錯;`OCO_FAILED` 之 `execState` 為 `executed`(買入已成交),OCO 本身見 `err.state.oco.execState` | settings 明設;傳 tdid;`OCO_FAILED` 不得重買 |
| 耗時(估計,非保證) | 讀最快約 5 秒失敗;進場 1 秒即拋 | 讀最壞約 9.6 秒;進場前全斷線約 10 秒(`NOT_ENTERED`);進場送出後斷線約 11～14 秒(`ENTRY_UNKNOWN`);成交後才斷線約 45 秒(兩腳各預算 20 秒);正常路徑多 1 次 GET(閘)與 1 次部位快照 | 檢查呼叫端自身逾時;**不得以外層逾時放棄後另起新 tdid** |
| 歷史查詢之起訖(`opBinaContractListOrdersHistory`、`opBinaContractListTradesFilled`) | `timeStart`、`timeEnd` 原樣交 `ott`(以當時本套件附之 `ott`:未給即現在;`2025-02-30` 查成 03-02 起;其他字串寫法照收) | 兩者必給;字串只收存在之 `'YYYY-MM-DDTHH:mm:ss'`,違者於任何請求前拋 `invalid timeStart: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`(`timeEnd` 同);`Date`、毫秒等非字串照舊交 `ott` | 起訖明給;只有日期、帶毫秒或時差等寫法改為 `'YYYY-MM-DDTHH:mm:ss'`(台北時間),或傳 `Date`、毫秒 |
| 時間函數 `ott` 之檔案(`src/ott.mjs`) | 本套件附之 | 移除;改用 `w-trade-backtest`(≥ 1.1.71)之 `src/ott.mjs`,匯出名稱相同(另有 `buildOtt`) | 以 `w-exchange-binance/src/ott.mjs` 匯入者改為 `import ott, { nowTpeStrp } from 'w-trade-backtest/src/ott.mjs'`,並於自己之 `package.json` 相依 `w-trade-backtest` ≥ 1.1.71 |
| 上列 `ott` 之解讀(直接以之解讀時間字串者) | 帶時差之字串依錯誤時刻(`'2025-01-01T20:00:00+08:00'` 得台北 12:00);不存在之日期順延(`2025-02-30` 得 03-02);`'2025-01-01 20:00:00'`、`'20250101'`、`true`、`false` 照收(`true`、`false` 當毫秒 1、0);年份 0000～0099 當 1900～1999 | 帶時差者依所示時刻;不帶時差者為台北牆鐘(日、秒、毫秒時間);不存在之日期、其他寫法、布林、物件為無效(`valueOf()` 為 `NaN`、`format()` 為 `'Invalid Date'`);年份照原值;台北歷史日光節約(1946～1979 等)之空窗往後推移、重疊取較早之時刻(舊取較晚),各主機皆然 | 檢查直接以 `ott` 解讀字串之呼叫;傳帶時差之字串者核對結果(舊值有誤) |
| 主機時區有日光節約者(如倫敦、紐約)之查詢起訖與時間字串(以上列 `ott`) | 部分時刻之 `ott(...).valueOf()`、`ott(...).format()` 偏移(多為 1 小時),`History`、`Trades` 之查詢起訖與回傳之 `timeStr`、下單回傳之時間欄隨之偏移 | 不隨主機時區(1980 年以後之時刻,台北、UTC 主機前後相同) | 曾於此類主機以本套件查歷史者,核對當時之查詢範圍 |
| `History`、`Trades` 之非時間值起訖(`true`、`false` 等,以上列 `ott`) | 當毫秒查(查成 1970-01-01 起) | 任何請求前拋 `invalid timeStart: must be earlier than timeEnd` | 起訖傳字串、`Date` 或毫秒 |
| 下單回傳之時間欄(`opBinaContractMarket`、`opBinaContractMarketUnits`、`opBinaSpotMarket` 之 `timeStart`;`opBinaSpotLimit` 之 `time`、`timeStart`) | 交易所回覆缺欄、非數值為 `'Invalid Date'`,`null` 為呼叫當下之時間,`0`、負值為 1970-01-01 前後之時間;數字字串亦 `'Invalid Date'` | 缺欄、`null`、`0`、負值、非數值皆 `''`(與 `History`、`Trades` 之 `timeStr` 缺欄同);數字字串依其值格式化 | 以時間字串判斷者另判 `''`;勿以此欄當下單時間之保證 |
| `History`、`Trades` 之 `timeStr` | 交易所欄位為負值、布林、陣列時為 1970-01-01 前後之字串,超出日期範圍為 `'Invalid Date'` | `''`(缺欄、`null`、`0` 前後相同) | 無 |
| 位數設定:`st.digPrice`、`st.digSpotQuantity`(`opBinaSpotMarket`、`opBinaSpotLimit`)、`st.digPrice`、`st.digContractQuantity`(`opBinaContractMarket`;`opBinaContractMarketUnits` 只 `digPrice`) | 只判「非負整數」而照收 `Infinity`、`'0x10'`、`150` 等:`'0x10'`、`150` 使價格與數量被靜默改為整數(格式化改用 0 位),`Infinity` 於現貨買入成交後才拋原生 `RangeError`(已買入而未掛 OCO);訊息為 `must be a non-negative integer` | 須為 0～100 之有效整數(數字或數字字串;前後空白、`'8.0'` 照收),否則**送任何請求之前**拋 `invalid st.<鍵>: must be an integer from 0 to 100`;0～100 內之有效值下單內容不變.幣安之實際精度較窄,超出者由交易所以 -1111 拒(確定未執行) | 檢查設定之位數;勿比對舊訊息 |
| 依金額定量之設定:`opBinaContractMarket` 之 `st.uTrade`、`st.notional`、`st.quantityLow` | 非數字之值(`'abc'`、`true` 等)視為未設定,`'0x10'` 當 16 | 未給(`undefined`、`null`、`''`)仍為未設定、不檢;給了而非有效數字即於送任何請求之前拋 `invalid st.<鍵>: must be a valid number` | 檢查設定;未設定者勿以非數字之字佔位 |
| `opBinaContractMarket` 之下單金額過小 | `uTrade` 取至 2 位小數後為 0(如 `st.uTrade` 未設時傳 0.004)照走,於改槓桿、保證金模式、持倉模式之後才於取標記價階段失敗(`NOT_ENTERED`、`stage:'mark'`、`entry.reason:'quantityInvalid'`) | 取至 2 位小數後須 ≥ 0.01,否則送任何請求之前拋 `invalid uTrade: must be a number not less than 0.01 after rounding to 2 decimals` | 無(原即無法下單) |
| `opBinaContractPlaceProtection` 之 `quantity`、`priceStopLoss`、`priceTakeProfit` | 以有效數字判定後**送原值**(`' 5 '`、`'1e3'`、`'+5'`、`'.5'` 原樣送交易所) | 送轉換值:一般十進位寫法者與原輸入相同(字串去頭尾空白);帶正負號、科學記號、省略整數或小數部分者展開為一般十進位字串(值不變,不經浮點) | 無(一般寫法不變) |
| `opBinaSpotLimit` 之數量(送出之 `workingQuantity`、`pendingQuantity` 與回傳之 `quantity`) | `uTrade ÷ price` 以浮點相除、乘 `10^digSpotQuantity` 後截位:商恰落在步長上者常少 1 個步長(`uTrade` 8.70、`price` 30、2 位送 `0.28`;11.50 ÷ 10 送 `1.14`;43.50 ÷ 10 送 `4.34`);位數逾約 15 時為二進位展開之殘值(10 ÷ 3、20 位送 `3.33333333333333392545`);商不落在步長上而與步長之差在浮點誤差內者可能多 1 個步長(`uTrade` 10.00000011、`price` 10.00000001、8 位送 `1.00000001`) | 十進位截位(`0.29`、`1.15`、`4.35`、`3.33333333333333333333`、`1.00000000`);其餘之值與舊值相同 | 無(原少或多 1 個步長者改正;以舊數量對帳者核對) |
| `opBinaSpotLimit` 之限價取至 `st.digPrice` 位後為 0 | 照送價格 `0.00`、數量 `''` 之單(`price` 0.004、`digPrice` 2) | 送任何請求之前拋 `invalid price: must be a positive number after rounding to st.digPrice decimals`;恰進位為最小跳動者照常(0.005 送 `0.01`) | 無(原即無法成交) |
| 止盈止損價:`opBinaSpotLimit`、`opBinaSpotMarket`、`opBinaContractMarket`、`opBinaContractMarketUnits` 送出之止盈止損價與回傳之 `priceTakeProfit`、`priceStopLoss` | `(1 ± r) × 價格` 以浮點相乘再四捨五入至 `digPrice` 位,積恰為半數者常捨錯邊(價格 105、止盈 r 0.001 送 `105.10`;價格 153、止損 r 0.005 送 `152.23`),積與半數之差在浮點誤差內者亦可能捨錯邊(價格 100.00、止盈 r `'0.00004999999999999999'` 送 `100.01`,十進位為 `100.00`);`opBinaSpotMarket` 之價格為浮點之均價(成交金額 ÷ 成交量) | 十進位計算,恰為半數者進位(`105.11`、`152.24`);`opBinaSpotMarket` 為 `(1 ± r) × 成交金額 ÷ 成交量`;回傳之 `priceStart`(均價或標記價)不變 | 無 |
| `opBinaSpotMarket` 之 OCO 數量 | 成交量 `executedQty` 非一般十進位寫法(`'2.9e-1'`、`'+0.29'`、`'.29'`、`'1.15E0'`)時退回浮點截位而少 1 個步長(`0.28`、`1.14`);前導 0(`'00.29'`)原樣送 | 一律十進位截位(`0.29`、`1.15`);前導 0 正規化(`'00.29'` 送 `0.29`);一般寫法者不變 | 無 |
| `opBinaSpotMarket` 之成交金額 `cummulativeQuoteQty` 非有效數字(`'0x10'`、`'Infinity'`) | 照掛 OCO(`'0x10'` 當 16 算止盈止損價;`'Infinity'` 送空字串之價格) | 不掛 OCO,拋 `BUY_UNPROTECTABLE`(`execState:'executed'`);缺欄者前後相同(皆 `BUY_UNPROTECTABLE`) | 已處理 `BUY_UNPROTECTABLE` 者無 |
| `opBinaContractMarket` 依金額定量之數量(`calcContractQuantity`) | 金額、價格以 `Math.round(Number(v) × 1e8)` 放大,逾約 3.36e7 者偶差 1 而少 1 個步長(`uTrade` 73661136.32、價格 2、2 位得 `36830568.15`);`digContractQuantity` 逾約 15 時為二進位展開之殘值(10 ÷ 3、20 位得 `3.33333333333333303727`);金額或價格逾約 1.8e300 時於本機拋 `RangeError`(`NOT_ENTERED`、`entry.reason:'quantityInvalid'`) | 十進位放大與格式化(`36830568.16`、`3.33333333333333333333`);逾 8 位小數者仍於第 8 位四捨五入(同舊);金額逾約 1.8e300 者照算(數量逾交易所上限者由交易所拒),價格逾之者數量為 0 而於本機拒(未設 `quantityLow` 者為 `invalid quantity: must be greater than 0`,有設者先以 `invalid quantity: must not be less than quantityLow` 拒) | 無 |
| 新增選項 `opt.symbolRule`(`opBinaSpotLimit`、`opBinaSpotMarket`、`opBinaContractMarket`、`opBinaContractMarketUnits`) | 無此選項;送出之數量與價格之精度只取 `st.digXxx`(10 之負冪) | 選填;給了則數量依 `stepSize` 之整數倍向下截位、價格依 `tickSize` 之整數倍四捨五入、`minNotional` 給了而不足即拒,全程十進位,見〈交易規則取位〉;給了時 `st.digXxx` 可不給.**未給(`undefined`、`null`)之行為與送出之內容不變**(除下三列之取位為 0 拒收) | 無(選用);給了而無效即於送任何請求之前以固定訊息拋 |
| 取位後為 0 之數量:`opBinaSpotLimit` | 照送數量 `0.00` 之 OTOCO(`price` 10000、`uTrade` 6、`digSpotQuantity` 2),本機假伺服器照收,交易所依規則必拒 | 送任何請求之前拋 `invalid quantity: must be greater than 0 after truncating to st.digSpotQuantity decimals`(給了 `opt.symbolRule` 者為 `… to opt.symbolRule.stepSize`);恰為一個步長者照送 | 無(原即無法成交) |
| 取位後為 0 之止盈止損價:`opBinaSpotMarket` | 照掛價格 `0.00` 之 OCO(均價 0.0049、2 位:止損價取位為 0) | 不掛 OCO,拋 `BUY_UNPROTECTABLE`(`execState:'executed'`,`err.state.buy` 帶買入資訊):均價於買入後才知,買入前無法拒;恰進位為一個跳動者照掛 | 已處理 `BUY_UNPROTECTABLE` 者無;買入後之持有須自行處理 |
| 取位後為 0 之止盈止損價:`opBinaContractMarket`、`opBinaContractMarketUnits` | 照進場,再送觸發價 `0.00` 之保護單(標記價 0.0049、2 位:多單止損價取位為 0;依交易所規則必被拒而部位無保護,屬推論,未於正式端點驗證) | 進場單之前拒:`NOT_ENTERED`(`err.state.stage:'mark'`、`err.state.entry.reason:'protectPriceInvalid'`),只送出讀取類請求(標記價等);恰進位為一個跳動者照常 | 無(原即部位無保護);新增 `entry.reason` 值 `protectPriceInvalid`、`notionalInsufficient`(後者僅給了 `opt.symbolRule.minNotional` 時) |
| 端點旗標 `opt.forceTest`、`st.forTestAll`、`st.binance.forTest`(全部對外操作) | 非布林之值視為未給 | 未給(`undefined`、`null`)才往下一層取(次序為 `opt.forceTest`、`st.forTestAll`、`st.binance.forTest`),三層皆未給為測試端點,與前相同;任一層給了而非布林(如 `'true'`、`'false'`、`0`、`1`)即於送任何請求之前拋 `invalid opt.forceTest: must be a boolean`、`invalid st.forTestAll: must be a boolean`、`invalid st.binance.forTest: must be a boolean`,較高層已給有效值者亦拋 | 設定檔、環境變數、命令列轉入之值先轉為布林;三層都檢查 |
| `opBinaContractMarket`、`opBinaContractMarketUnits` 之 `opt.setLever`、`opt.setCrossMargin`、`opt.setDualSide`、`opt.entryDeadlineMs` | 前三者恰為 `true` 才送該項設定,其他值不送;`entryDeadlineMs` 非正數視為不限時,大於 2147483647 照收 | 未給(`undefined`、`null`)為不送、不限時,與前相同;前三者給了而非布林拋 `invalid opt.setLever: must be a boolean`(另兩鍵同),`entryDeadlineMs` 給了而非大於 0 且不超過 2147483647 之數字或數字字串拋 `invalid opt.entryDeadlineMs: must be a number greater than 0 and at most 2147483647`,皆於送任何請求之前 | 不送設定者給 `false` 或不給;不限時者不給或給 `null`,勿以 `0`、`-1`、`Infinity` 表示 |
| `opBinaContractQueryOrderByClientId` 之 `opt.symbol` | 非字串與空字串視為未給,查 `st.symbol` | 未給(`undefined`、`null`)才查 `st.symbol`,與前相同;其他非非空字串之值於送任何請求之前拋 `invalid opt.symbol: must be a non-empty string` | 不指定標的者不給或給 `null`,勿給 `''` |
| 回傳之時間字串欄(下單類之 `timeStart`、`time`,`History`、`Trades` 之 `timeStr`) | 交易所欄位為十六、八、二進位寫法之字串(如 `'0x10'`)時依其值格式化 | `''`(同其他非數值) | 無(交易所之毫秒數為一般十進位) |
| `opt` 本身(全部對外操作) | 字串、數字、布林、陣列、`Map` 等視為未給(各鍵取預設);類別實例與繼承而來之鍵照讀;讀取某鍵即拋錯者拋出原錯誤 | 未給(`undefined`、`null`)與前相同;其餘須為一般物件(物件字面值,或原型為 `null` 者),否則(字串、數字、布林、陣列、函數、`Map`、類別實例、以 `Object.create(…)` 繼承其他物件者、已撤銷之 `Proxy`)於送任何請求之前拋 `invalid opt: must be a readable object`.只讀自有屬性,每鍵於入口只取一次(執行中再改 `opt` 不影響本次);讀取某鍵即拋錯者拋 `invalid opt.<鍵>: must be …`,`opt.onTrace` 則視為未給 | 以類別實例或繼承共用預設值者,傳入前組成一般物件(`{ ...opt }` 只含自有而可列舉之鍵,繼承而來之鍵與類別之存取器須自行列出) |
| 參數物件內之識別碼:`opBinaContractCancelOrder` 之 `orderId`、`clientOrderId`,`opBinaContractCancelAlgoOrder` 之 `algoId`、`clientAlgoId`,`opBinaContractQueryOrderByClientId` 之 `ids`,`opBinaContractQueryOrderInfo` 之 `o` | 撤單:給了有效之 `clientOrderId`(`clientAlgoId`)時不檢 `orderId`(`algoId`);交易所單號為 BigInt 者拒,訊息為 `invalid orderId: must be a positive integer or a numeric string`(`algoId`、`o.idEntry`、`o.idTp`、`o.idSl` 同);`ids`:兩鍵恰一個有效即以之查,另一個無效者略過;`o.tdid` 無效而另有 ID 時略過,`o.idEntry`、`o.idTp`、`o.idSl` 為 `''` 視為未給 | 未給(`undefined`、`null`)與前相同;給了而無效即於送任何請求之前拋(即使另有有效者):`invalid orderId: must be a positive integer given as a numeric string, a BigInt or a safe integer`(`algoId` 同)、`invalid clientOrderId: must be a non-empty string`(`clientAlgoId` 同)、`invalid ids.clientOrderId: must be a non-empty string`(`ids.clientAlgoId` 同;`ids` 只給一個而無效者原為 `invalid ids: must have exactly one of …`)、`invalid o.tdid: must be a non-empty string`、`invalid o.idEntry: must be a positive integer given as a numeric string, a BigInt or a safe integer`(`o.idTp`、`o.idSl` 同).交易所單號加收大於 0 之 BigInt(見〈交易所單號〉) | 沒有之識別碼不給或給 `null`,勿以 `''`、`0` 佔位;比對交易所單號之錯誤訊息者改比新訊息 |
| 以套件入口(`main`,即打包檔 `dist/w-exchange-binance.umd.js`)使用者之連線方式 | 打包檔內嵌 `axios` 之瀏覽器版,請求走 `fetch`:每請求新連線之設定與代理環境變數皆無作用 | 內嵌 Node 版,與 `src/` 相同:每請求新連線且回應後即關;依循代理環境變數(`HTTPS_PROXY`、`HTTP_PROXY`、`NO_PROXY`);打包檔約由 414 KB 增為 679 KB.對外操作之結果與錯誤分類不變(本機假伺服器 427 案,新舊打包檔結果相同) | 執行環境設有代理環境變數而不欲經代理者,以 `NO_PROXY` 排除或移除該變數;直接匯入 `src/` 者無影響 |
| 讀取設定檔失敗時之錯誤(`src/getSettings.mjs`;範例腳本所用,讀工作目錄之 `settings.json`) | 拋出檔案系統或 JSON5 之原錯誤物件 | 拋出固定訊息之 `Error`,以 `code` 分辨:不存在為 `settings.json not found`(`ENOENT`);讀不到為 `failed to read settings.json`(系統錯誤碼,如 `EISDIR`、`EBUSY`、`EPERM`);不是合法 JSON5(含空檔)為 `invalid settings.json: must be valid JSON5`(`E_INVALID_JSON5`,位置見 `lineNumber`、`columnNumber`).不帶 `path`、`syscall`、`errno`、`cause`.讀取成功者之回傳不變 | 比對舊訊息、`SyntaxError` 或 `err.path` 者改判 `code` |
| `calcContractUnitsQuantity` 之 `opt`:帶 `Symbol.toStringTag` 之物件、`Proxy` | 未給緩衝時,是否補本套件之預設緩衝依標籤與原型判定;判定時 `Proxy` 之陷阱拋錯者拋出該錯誤 | 只依原型判定(wsemi `isPlainObj`),帶標籤者視同一般物件;判定時拋錯者不是一般物件,拋 `invalid opt: must be an object`.判為一般物件而未給緩衝者,其任一鍵(含標籤)讀取即拋錯時拋出該錯誤.其餘之結果不變 | 無 |
固定設定:全部 client `timeout:3000`(暫定,單一常數 `BINA_TIMEOUT_MS`)、`retries:0`、`recvWindow:5000`、每請求新連線且回應後即關(不累積閒置連線).新增對外操作 `opBinaContractPlaceProtection`、`opBinaContractQueryOrderByClientId`.

### 呼叫端義務(本套件做不到)

1. 呼叫前把 tdid 與意圖落盤;程序重啟後以 `opBinaContractQueryOrderInfo(st, { tdid })` 查三腳再決定.
2. `ENTRY_UNKNOWN`、`UNKNOWN` 未過 `conclusiveAfter` 不重呼叫;同程序內狀態未知之 ID 不釋放(再呼叫得 `TDID_IN_FLIGHT`、`ID_USED`),查清後須換新.`TDID_USED`、`ID_USED` 不得換新 ID 重下:前次可能已成交,先查清.
3. `ENTERED_*` 須有人或程式接手:保護單仍無法確認時本套件只回報明確錯誤與當下狀態,**不自動平倉**.
4. 定期跑 `opBinaContractCancelResidualOrders`:部位歸 0 而留著之單仍可能觸發並反向(測試端點實測),間隔越短窗越小.
5. 平倉前自行查部位並以實際量下單,穩定之 `clientOrderId` 用於去重:hedge 模式重複或超量平倉會反向成負部位(測試端點實測).
6. 不以 `Promise.race` 包裝下單後另起新 tdid:外層放棄不會中止已送之單.

### `err.outcome`(合約進場)

| outcome | 情形 | 本次是否增加部位 |
|---|---|---|
| `TDID_IN_FLIGHT`、`TDID_USED` | 同 tdid 在途或已用過 | 本次未送單;前次見 `err.state`(`TDID_IN_FLIGHT` 在 `err.state.previous`),前次可能已成交 |
| `NOT_ENTERED` | `err.state.stage`:`precheck`、`setup`、`mark`、`deadline`、`entry` | 否(不代表帳戶無部位;`precheck` 也不代表前次未成交) |
| `ENTRY_UNKNOWN` | 回查無定論 | **未知**;未掛保護;帶 `tSign`、`conclusiveAfter`、`clientOrderId`;不得重送 |
| `ENTERED_PARTIAL_UNKNOWN` | 已知部分成交而終局未明 | 是,至少 `maxExecutedQty`;已**嘗試**以該量掛保護,兩腳結果須判 `err.state.sl`、`err.state.tp`、`err.state.protectOutcome`(`null` 為兩腳皆掛上) |
| `ENTERED_SL_ONLY`、`ENTERED_TP_ONLY`、`ENTERED_UNPROTECTED`、`ENTERED_PROTECTION_UNKNOWN`、`ENTERED_POSITION_CHANGED` | 進場已成交,保護單未全部確認;`reason:conflict` 表同 ID 舊單量價不符而未掛(舊單可能仍在) | 是 |

`err.execState`:`notExecuted` 本次確定未執行、`unknown` 狀態未知(含 `TDID_USED`、`ID_USED`:本次未送單但前次可能已成交);組合操作另有 `executed`(進場或買入已成交,保護單狀態見 `err.state`).`opBinaContractPlaceProtection` 依兩腳實況:有掛上或已觸發為 `executed`,否則有未知為 `unknown`,皆確定未掛為 `notExecuted`;同 ID 已觸發者不再送,要另掛須換新 tdid.

### 未驗證事項

全部行為實測僅於測試端點(`demo-fapi.binance.com`)與本機假伺服器,**發布後須由人依下列清單於正式端點首跑驗收**:

1. 市價單 `RESULT` 回 FILLED、欄位、延遲 p99.
2. hedge 模式超量平倉、無部位時條件單觸發是否反向(測試端點反向;結果影響殘餘風險、殘單判定與「先進場後掛保護」之理由).
3. 開啟中同 `clientAlgoId`、`newClientOrderId` 之 -4116;觸發後 ID 不佔位.
4. 查單與部位之落後.
5. `recvWindow`、時鐘差、`-1021` 兩種訊息.
6. 延遲尖峰之真實持續時間(定 `timeout`).
7. `closePosition`(若採用).

現貨全部未實測.另有「過視窗查無且部位未變即判未執行」為最弱假設,非數學保證.

## 交易所單號(`orderId`、`algoId`)

交易所之單號可大於 JavaScript 之安全整數(`Number.MAX_SAFE_INTEGER`,9007199254740991).SDK 把回應內大於安全整數之整數解析為 BigInt,其餘為數字,故同一欄位可能為數字或 BigInt.

- **傳入**:`opBinaContractCancelOrder` 之 `orderId`、`opBinaContractCancelAlgoOrder` 之 `algoId`(單一值或物件內之鍵)與 `opBinaContractQueryOrderInfo` 之 `o.idEntry`、`o.idTp`、`o.idSl`,收大於 0 之數字字串(`'8389765912345678901'`)、BigInt(`8389765912345678901n`)或安全整數之數字,一律轉為字串後送出.大於安全整數之**數字**已失真(可能為不存在之單或別的單),於送任何請求之前拋 `invalid orderId: must be a positive integer given as a numeric string, a BigInt or a safe integer`(名稱依所給之鍵),改以字串或 BigInt 給.
- **`opBinaContractListOrders` 所列之單**可整個物件傳入撤單(`isAlgo` 為 `true` 者用 `opBinaContractCancelAlgoOrder`,否則用 `opBinaContractCancelOrder`):有自訂 ID 者以自訂 ID 撤,否則以交易所單號撤.
- **回傳**:普通單之 `orderId`、algo 單之 `algoId`(`opBinaContractListOrders`)、`opBinaContractMarketEntry` 之 `orderId` 與各操作所附之交易所原始回應為數字或 BigInt;`opBinaContractListOrders` 之 algo 單之 `orderId`、`opBinaContractListOrdersHistory` 之 `orderId`、`actualOrderId`、`opBinaContractListTradesFilled` 之 `id`、`orderId`、`opBinaContractMarket` 之 `idEntry` 與 `opBinaContractQueryOrderInfo` 之 `idEntry`、`idTp`、`idSl` 為字串.存檔或比對前以 `String()` 轉為字串:BigInt 不能直接交 `JSON.stringify`,也不可以 `Number()` 轉換.

## 以單位數定量(合約進場)

`opBinaContractMarketUnits(st, ott, mode, tdid, units, rTakeProfit, rStopLoss, opt)`:除定量方式外同 `opBinaContractMarket`(流程、`err.outcome`、呼叫端義務皆同;錯誤訊息之字首為 `opBinaContractMarketUnits`).`opBinaContractMarket` 之行為與回傳不變.

| 項 | 內容 |
|---|---|
| 進場數量 | `units × q0(送單當下之標記價)`;`q0 = k × stepSize`,`k = max(⌈minQty ÷ stepSize⌉, ⌈minNotional × (1 + buffer) ÷ (標記價 × stepSize)⌉)`,即步長之整數倍、不小於最小數量、名義不低於 `minNotional × (1 + buffer)` 之最小值 |
| 計算之來源 | `q0` 與數量字串由 `w-trade-backtest` 之 `calcBaseUnitQuantity` 求得;交易規則與緩衝之有效性與可計算性由其 `buildBaseUnitNotional` 判定(訊息之名稱為 `opt`,如 `invalid opt.rule.stepSize: …`、`invalid opt.buffer: …`、`invalid opt: step count k …`).兩檔(`w-trade-backtest/src/calcBaseUnitQuantity.mjs`、`w-trade-backtest/src/buildBaseUnitNotional.mjs`)只在以單位數定量時才動態載入,經 `src/` 或經 `main`(`dist/` 之打包檔;打包時兩檔列為 external)使用皆取已安裝之回測套件之檔;未用新入口者不依賴它們;載入失敗即拋 `calcBaseUnitQuantity unavailable: …` 或 `buildBaseUnitNotional unavailable: …`,不送任何請求 |
| 數字類之輸入 | `units`、`opt.maxNotional`、`opt.maxUnits`、交易規則之數值、`opt.buffer` 皆收數字或數字字串(如交易所回之 `'0.001'`、表單之 `'3'`),通過即轉為 Number 後使用,定量資訊所記為轉換值 |
| `units` | 有效整數且 ≥ 1(安全整數內;`'3'`、`'22.00'` 等整數值之數字字串亦收;小數、`'1.5'` 拒).把金額誤當單位數由必給之每單名目之上限與其下界擋下 |
| 每單名目之上限 `opt.maxNotional` | **必給**,有效數字且 > 0,無預設.**送任何請求之前**:`units × minNotional × (1 + buffer)`(每單名目之下界,與價格無關)> 上限即拋(十進位精確比較,恰等於者不拒).**標記價取得後**:計畫名義(`units × q0 × 標記價`)超過即不送進場單:`NOT_ENTERED`(`stage:'mark'`、`entry.reason:'notionalExceeded'`;計算值見 `err.state.unit`).上限以送單當下之標記價計,實際成交名義(成交價 × 成交量)可能因滑價略高 |
| 單位數之上限 `opt.maxUnits` | 選填,有效整數且 ≥ 1;`units` 超過即拋,不送任何請求 |
| 交易規則 `opt.rule` | `{ stepSize, minQty, minNotional, maxQty?, symbol? }`(其他欄位不讀).未給(`undefined`、`null`)則由設定物件轉成:`stepSize = 10^-st.digContractQuantity`、`minQty = st.quantityLow`、`minNotional = st.notional`,三者皆須給(訊息為 `invalid st.<欄>: …`).帶 `symbol` 者須等於 `st.symbol`(不符即拋,不送任何請求;未帶者照收 —— 手給之規則不核標的).帶 `maxQty` 者:`units × ⌈minQty ÷ stepSize⌉ × stepSize`(最小合法數量,與價格無關)> `maxQty` 即於送任何請求之前拋(精確比較);標記價取得後之數量超過即不送進場單(`entry.reason:'quantityExceeded'`) |
| 緩衝 `opt.buffer` | 有效數字且 0 ≤ buffer ≤ 1(回測套件收 ≥ 0,本套件另限 ≤ 1);未給取 `BUFFER_DEFAULT`(0.1),由本套件明傳給回測套件之函數 |
| 檢測 | `units`、上限之有效性與其下界、`opt.rule`、`opt.buffer` 與規則之可計算性(`buildBaseUnitNotional` 之判定,例:`⌈minQty ÷ stepSize⌉` 超過安全整數)皆於任何請求(含帳戶設定)前檢測;各鍵給了而無效即拋(影響下單數量,不視為未給);依標記價計算失敗(格數超過安全整數、標記價非正)為 `NOT_ENTERED`(`stage:'mark'`、`entry.reason:'quantityInvalid'`) |
| 重試 | `entry.reason` 為 `notionalExceeded`、`quantityExceeded` 者,同一價位下必再被拒(非暫時性),呼叫端勿自動重試;讀取標記價失敗(`stage:'mark'`、`entry.reason` 為 `null`)才是暫時性 |
| 不使用 | 下單金額與 `st.uTrade` |
| 出場 | 止損止盈之數量 = 實際成交量(同 `opBinaContractMarket`),不以掛單時之價格重算 |
| 定量資訊 | `err.state.unit` 與成功回傳之 `unit`:`{ units, rule, buffer, maxNotional, maxUnits, k, q0, n0, quantityStr, notional }`(未及定量者 `k` 以下為 `null`) |
| 回傳 | 同 `opBinaContractMarket`,末尾另帶 `units`、`unit`.`uTrade` 為計畫名義(數量 × 標記價,2 位小數;部分成交而成功回傳時仍為全量之計畫值,實際以 `uTradeReal` 為準);`opBinaContractMarket` 之 `uTrade` 則為輸入之下單金額 |
| 持倉模式 | 同 `opBinaContractMarket`,只支援雙向持倉(進場帶 `positionSide`);所需保證金隨單位數與價格而變 |

交易規則之取得與輔助函數(`src/calcContractUnitsQuantity.mjs`;以下兩個取得函數之欄位檢測為本套件自做,以給出 `st`、`symb` 之欄名):

- `getContractRule(st)`:由設定物件轉成(如上).
- `getContractRuleFromSymbol(symb)`:由 `opBinaContractQuerySymbolInfor` 之回傳轉成;`stepSize`、`minQty`(與有給時之 `maxQty`)取 `filters` 之 `MARKET_LOT_SIZE`(市價單之數量規則,不取 `LOT_SIZE`),`minNotional` 取 `MIN_NOTIONAL` 之 `notional`,另帶商品資訊之 `symbol`;缺或無效即拋,不改取其他 filter.
- `calcContractUnitsQuantity(price, rule, opt)`(預設匯出,非同步):回 `{ k, q0, n0, units, quantity, notional, quantityStr }`,參數、回傳與錯誤訊息同 `calcBaseUnitQuantity`;`opt.buffer` 未給時明傳 `BUFFER_DEFAULT`.**只計算,不做 `opBinaContractMarketUnits` 之任何較嚴之檢查**(每單名目與單位數之上限與其下界、緩衝 ≤ 1、規則之標的與 `maxQty`).
- `loadCalcBaseUnitQuantity()`、`loadBuildBaseUnitNotional()`:回同步之 `calcBaseUnitQuantity`、`buildBaseUnitNotional`,供須在同步段內定量或檢測者先載入一次(同上,只計算或判定).
- 送單前之檢查(具名匯出,供以上自行定量並下單者重用;無效即拋 `invalid <name>…`,不回顯值):`checkContractUnits(units, name)`、`checkContractMaxNotional(v, name)`、`checkContractMaxUnits(v, name)`(皆收數字或數字字串,回 Number;後者未給回 `null`)、`checkContractRuleBuffer(build, rule, buffer, units, name)`(`build` 為 `loadBuildBaseUnitNotional()` 之回傳;判定交 `build({ rule, buffer, units }, name)`,另限緩衝 ≤ 1、檢 `maxQty`、`symbol`;回 `{ rule, buffer }` 之轉換值)、`checkContractBounds(calc, rule, buffer, units, maxNotional)`(上限之下界;`calc` 為 `loadCalcBaseUnitQuantity()` 之回傳).標的之核對(`rule.symbol` 等於本單之標的)與標記價後之上限比較須由呼叫端自做.

```alias
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from './src/WExchangeBinance.mjs'
import { getContractRuleFromSymbol } from './src/calcContractUnitsQuantity.mjs'

let symb = await webina.opBinaContractQuerySymbolInfor(st, 'ETHUSDT')
let rule = getContractRuleFromSymbol(symb)
// rule => { stepSize: 0.001, minQty: 0.001, minNotional: 20, maxQty: 10000, symbol: 'ETHUSDT' }

//標記價2000時: q0 = 0.011(名義22), 3單位送0.033(名義66 ≤ 上限80)
let res = await webina.opBinaContractMarketUnits(st, ott, 'long', tdid, 3, 0.04, 0.02, { rule, maxNotional: 80 })
```

## 交易規則取位(`opt.symbolRule`)

四個下單入口(`opBinaSpotLimit`、`opBinaSpotMarket`、`opBinaContractMarket`、`opBinaContractMarketUnits`)之選填選項 `opt.symbolRule`:由呼叫端注入交易所之交易規則(與 exchangeInfo 之 filters 同語意),使送出之數量與價格取交易所要求之倍數(非 10 之冪者如 `0.25`、`0.5`、`5` 亦可);未給(`undefined`、`null`)則送出之內容與位數寫法(`st.digXxx`,10 之負冪)相同,見〈Breaking changes〉.**本套件不自行向交易所取規則**(不新增請求、不快取):合約可由 `getSymbolRuleFromContractInfor(symb)` 自 `opBinaContractQuerySymbolInfor` 之回傳轉出,現貨由呼叫端自讀(`PRICE_FILTER.tickSize`、`LOT_SIZE.stepSize` 或 `MARKET_LOT_SIZE.stepSize`、`NOTIONAL.minNotional` 或 `MIN_NOTIONAL`)後給.

| 鍵 | 型別 | 用途 |
|---|---|---|
| `tickSize` | 必給,大於 0 之有效數字 | 價格跳動單位(`PRICE_FILTER.tickSize`):限價與止盈止損價四捨五入(恰為半數者進位)至其整數倍 |
| `stepSize` | 必給,大於 0 之有效數字 | 數量步長(`LOT_SIZE`、`MARKET_LOT_SIZE` 之 `stepSize`):數量向下截位至其整數倍(商恰落在步長上者不少 1 個步長) |
| `minNotional` | 選填(`undefined`、`null` 為未給),非負之有效數字(0 表不限) | 最小名義價值:數量 × 價格不足即拒,恰等於不拒 |

- **數值**:全程十進位(BigInt 定點),不經浮點;`tickSize`、`stepSize`、`minNotional` 收數字或十進位字串(前後空白、`'+0.25'`、`'.5'`、`'5.'` 照收),一般十進位以外之寫法依 `toPlainNum` 展開(值不變):`'1e-8'` 為 `0.00000001`、`'2.5e-3'` 為 `0.0025`、數字 `1e-7`、`1e21` 亦展開為一般十進位;`'0x10'`、`Infinity`、`NaN`、`''`、物件為無效.正負與範圍之判定依 wsemi 之 `isenum`(浮點判定),故指數超出雙精度範圍者(`'1e400'`、`'1e-400'`:上溢,或非零字面值下溢為 0;三個欄位皆然,含 `minNotional`)為無效,範圍內者即使位數極多(如 `'5e-324'`)照收並展開(送出之字串隨步長之位數而極長,由交易所拒).送出之數量與價格以步長、跳動單位之小數位數格式化(`'0.0100'` 同 `'0.01'`;整數倍如 `5` 送 `'1005'` 無小數).
- **無效即拒**:`opt.symbolRule` 給了而無效(非物件、`tickSize`/`stepSize` 非大於 0 之有效數字、`minNotional` 給了而非非負之有效數字、讀取即拋錯之物件),於**送出任何請求之前**以固定訊息拋,訊息不回顯值:`invalid opt.symbolRule: must be an object`、`invalid opt.symbolRule.tickSize: must be a positive number`、`invalid opt.symbolRule.stepSize: must be a positive number`、`invalid opt.symbolRule.minNotional: must be a non-negative number`;其餘鍵忽略,各鍵只讀一次(檢測之值即使用之值).
- **位數設定 `st.digXxx`**(`digPrice`、`digSpotQuantity`、`digContractQuantity`):未給 `opt.symbolRule` 者必給、判定同前(0～100 之有效整數);**給了 `opt.symbolRule` 者可不給**(`undefined`、`null`、`''`),此時送出之內容與位數無關(給了有效位數亦不影響);**給了而無效仍於送出任何請求之前拒**(訊息同前:`invalid st.<鍵>: must be an integer from 0 to 100`),不因不使用而放過——判斷是檢測之值即使用之值之延伸:設定若有誤,不讓它隨 `symbolRule` 之有無時有時無地被忽略.
- **取位為 0 即拒**(與是否給 `symbolRule` 無關,見〈Breaking changes〉):

| 入口 | 數量為 0 | 限價為 0 | 止盈止損價為 0 | `minNotional` 不足 |
|---|---|---|---|---|
| `opBinaSpotLimit` | 送任何請求之前拋 `invalid quantity: must be greater than 0 after truncating to opt.symbolRule.stepSize`(位數寫法:`… to st.digSpotQuantity decimals`) | 送任何請求之前拋 `invalid price: must be a positive number after rounding to opt.symbolRule.tickSize`(位數寫法之訊息不變) | 不會發生(限價取位後 ≥ 1 個跳動,止損比例 < 0.15,故止盈止損價 ≥ 0.85 個跳動,四捨五入後 ≥ 1 個跳動),不另判 | 送任何請求之前拋 `invalid quantity: price times quantity must not be less than opt.symbolRule.minNotional`(數量取位後 × 取位後之限價) |
| `opBinaSpotMarket` | 買入後 `BUY_UNPROTECTABLE`(成交量依 `stepSize` 截位為 0) | 不適用(市價) | 買入後 `BUY_UNPROTECTABLE`,不掛 OCO(均價 = 成交金額 ÷ 成交量,買入前未知) | 買入前:`invalid uTrade: must not be less than opt.symbolRule.minNotional`(市價之名義為下單金額;買入後不以成交量 × 均價重判) |
| `opBinaContractMarket`、`opBinaContractMarketUnits` | `NOT_ENTERED`(`stage:'mark'`、`entry.reason:'quantityInvalid'`),進場單之前 | 不適用(市價) | `NOT_ENTERED`(`stage:'mark'`、`entry.reason:'protectPriceInvalid'`),進場單之前 | 依金額定量:送任何請求之前判 `uTrade`(`invalid uTrade: must not be less than opt.symbolRule.minNotional`);取得標記價後判數量 × 標記價:`NOT_ENTERED`(`entry.reason:'notionalInsufficient'`),進場單之前;依單位數定量只有後者 |

- **現貨市價之買入後拒**:成交均價於買入後才知,故止盈止損價取位為 0 只能於買入後判定,歸 `BUY_UNPROTECTABLE`(已買入、未掛保護、`execState:'executed'`),**不能於買入前拒**.買入前以報價預測均價之作法(多一次行情請求、報價與成交價之差距使預測可能誤拒或漏拒)本版未做.
- **依單位數定量**(`opBinaContractMarketUnits`):數量仍由 `opt.rule` 求得(`q0` 之語意不變),再向下截位至 `stepSize` 之整數倍:`stepSize` 與規則之步長相同者逐位不變,較大者數量變小(`units × 最小合法數量` 之語意不再成立,`err.state.unit` 仍記規則求得之值),截位為 0 即 `quantityInvalid`;止盈止損價取 `tickSize`;`minNotional` 以數量 × 標記價判.
- **依金額定量**(`opBinaContractMarket`):數量由 `calcContractQuantityStep`(`calcContractQuantity` 之步長版,見下)求得:`st.notional`(給了者,不足只補 1 個步長)、`st.quantityLow` 之規則同位數寫法;`opt.symbolRule.minNotional` 不足則拒而不補量(補量語意仍只屬 `st.notional`);下單金額 `uTrade` 須不低於 `minNotional`(與 `st.notional` 對 `uTrade` 之要求同語意,送任何請求之前判,補量後之名義不計入此判定;`st.notional` 設得小於 `minNotional` 者,`uTrade` 介於兩者之間即被拒),取得標記價後再判實際之數量 × 標記價.

`getSymbolRuleFromContractInfor(symb)`(`src/calcContractUnitsQuantity.mjs`,純函數,不請求):由 `opBinaContractQuerySymbolInfor` 之回傳轉出 `{ tickSize, stepSize, minNotional }`:`tickSize` 取 `PRICE_FILTER`、`stepSize` 取 `MARKET_LOT_SIZE`(市價單之數量規則,不取 `LOT_SIZE`,同 `getContractRuleFromSymbol`)、`minNotional` 取 `MIN_NOTIONAL.notional`;值原樣帶出(字串不經浮點);缺 filter 或欄位無效即拋(`invalid symb.filters: must be a non-empty array`、`invalid symb.filters.<filter>.<欄>: must be a positive number`〔`minNotional` 為 `must be a non-negative number`〕,不回顯值).回傳可直接作 `opt.symbolRule`.**不擴充 `getContractRuleFromSymbol`**:其回傳(`{ stepSize, minQty, minNotional, maxQty?, symbol? }`,數值為 Number、`minNotional` 須大於 0)為既有對外形狀且已用於 `opt.rule`,加欄位或改型別皆為破壞性變更,另立新函數則 `opt.rule` 之用法不變.

```alias
let symb = await webina.opBinaContractQuerySymbolInfor(st, 'ETHUSDT')
let symbolRule = getSymbolRuleFromContractInfor(symb)
// symbolRule => { tickSize: '0.01', stepSize: '0.001', minNotional: '20' }

let res = await webina.opBinaContractMarket(st, ott, 'long', tdid, 100, 0.04, 0.02, { symbolRule })
// 數量取 0.001 之倍數,止盈止損價取 0.01 之倍數;標記價 3000.37 時數量 0.033(100 ÷ 3000.37 = 0.03333…)、止盈 3120.38、止損 2940.36
```

`calcContractQuantityStep(uTrade, price, step, opt)`(`src/calcContractQuantity.mjs`,內部用):`calcContractQuantity` 之步長版,`step` 為十進位定點 `{ m, s }`;參數判定、`quantityLow`、`notional` 與補 1 個步長之規則同 `calcContractQuantity`,金額、價格與名義以十進位精確計算.

## Testing

```alias
npm test
```

預設只跑離線測試(本機假伺服器,固定埠 8297,假金鑰);連外測試須明確啟用,且只連測試端點:

```alias
BINA_LIVE_TEST=1 npm test
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-exchange-binance/WExchangeBinance.html).
