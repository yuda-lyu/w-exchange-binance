# 規則帳本:入口檢查、下單參數與定量

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

## R-INPUT 入口檢查與訊息

**規則**:依 `dspec/輸入參數之檢測機制.md`:檢測先於副作用(V17);訊息 `invalid <名稱>: must be <種類>`,不回顯值(V19、V20);必須參數無效即拋(K2);opt 非預期視為未給(K3,**刻意例外** `opBinaContractMarketEntry` 之 `opt.clientOrderId`:此鍵用於去重,靜默換 ID 使去重失效,無效即拋;`opBinaContractMarketUnits` 之 `opt.rule`、`opt.buffer`、`opt.maxNotional`(必給)、`opt.maxUnits`:影響下單數量或金額(dspec §11 視同安全相關 opt),給了而無效即拋、不改用預設,見 R-UNITS);數字類收數字與數字字串,判定通過即轉型、其後用轉換值(K4、K7;R-UNITS 之 `units`、上限、規則、緩衝已套);ID 視為字串(K6).`tdid` 合約 `^[.A-Z:/a-z0-9-]{1,30}$`,現貨 `^[A-Za-z0-9-]{1,30}$`,不含 `_`.

**歷史查詢起訖**(`opBinaContractListOrdersHistory`、`opBinaContractListTradesFilled`;單一判定 `src/checkTimeInput.mjs`):`timeStart`、`timeEnd` 必給(`undefined`、`null` 即拋);字串須通過 wsemi `istime`(存在之時間 `'YYYY-MM-DDTHH:mm:ss'`);非字串(`Date`、毫秒等)交注入之 `ott`;順序為:確認 `ott` 是函數 → 起訖之本檢測 → 呼叫 `ott` 轉毫秒 → 起須早於訖,皆在任何請求之前,兩函數同口徑;訊息 `invalid <名稱>: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`.字串通過 `istime` 即以原值查詢(以回測套件之 `ott`,年份 0000～0099 亦照原年份,檢測值即使用值);`ott` 解讀為無效之非字串值於任何請求前拋 `invalid timeStart: must be earlier than timeEnd`.測試:`test/api-binaFakeTimeRange.test.mjs`、`test/api-binaFakeHostTz.test.mjs`.

**盤點指令**:`git grep -n "throw new Error" -- src` 逐筆看訊息無 `${輸入}`;`git grep -n "checkTimeInput(" -- src`(History、Trades 各起、訖 2 處).

**刻意不套**:`opt.debug`(規格 K3 之 `debug` 由 §7 opt 解析函數統一實作,該函數未定案,規格為草案).

決定下單內容之設定與參數(位數、數量、價格、金額、門檻)之判定見 R-ORDERPARAM(K3 之例外).

## R-ORDERPARAM 下單參數於送單前嚴格判定

需求出處:排程第 1095 項(審計 EB-D1～EB-D5;主控裁示:交易數量屬寫入/資料範圍類,為 K3 之例外);排程第 1106 項(EB-D6:`opBinaSpotLimit` 之數量浮點截位,與同類盤點,規則 7).

**規則**:

1. **R-ORDERPARAM-01 時點與處置**:決定下單內容之參數(位數、數量、價格、金額、數量與名義門檻)給了而無效即拒(不改用預設、不視為未給),一律於送出任何請求(含閘查詢、帳戶設定、標記價)之前判定;判定後只用轉換值(K4、K7).訊息 `invalid <名稱>: must be <種類>`,不回顯值.
2. **R-ORDERPARAM-02 位數**:`st.digPrice`、`st.digSpotQuantity`、`st.digContractQuantity` 與 `calcContractQuantity` 之 `digContractQuantity` 以 wsemi `iseint(v, { min: 0, max: 100 })` 判定,單一判定 `src/checkOrderParams.mjs` 之 `checkDigits`(範圍常數 `DIG_MIN`、`DIG_MAX`),訊息 `invalid <名稱>: must be an integer from 0 to 100`.**範圍之依據**:本套件 `getContractRule` 既有之界(0～100),即 wsemi `dig` 與 `toFixed` 可用之位數(與 wsemi `iseint` 之 `use: 'digits'`、`dig` 之 `idig` 所載範圍相同);超出者 `dig` 靜默改用 0 位(價格與數量被改為整數)、`padEnd`／`toFixed`／`BigInt` 拋原生錯誤.幣安之實際精度(合約交易規則之 `pricePrecision`、`quantityPrecision`;現貨 `baseAssetPrecision`、`quotePrecision` 為 8)較窄,0～100 內而超過交易所精度者由交易所以 -1111 拒(分類表白名單,確定未執行),非本套件靜默改變.
3. **R-ORDERPARAM-03 選填之門檻**:`opBinaContractMarket` 之 `st.uTrade`、`st.notional`、`st.quantityLow` 與 `calcContractQuantity` 之 `opt.quantityLow`、`opt.notional` 以 `readOptNum` 讀:未給(`undefined`、`null`、`''`;`''` 為本套件既有之「未設定」)不檢;給了須 `isenum`,否則拋 `invalid <名稱>: must be a valid number`;值 ≤ 0 沿用「不檢」.
4. **R-ORDERPARAM-04 金額與價格**:`opBinaContractMarket` 之 `uTrade` 取至 2 位小數後須 ≥ 0.01(`invalid uTrade: must be a number not less than 0.01 after rounding to 2 decimals`),否則定量必為 0 而失敗於帳戶設定之後;`calcContractQuantity` 之 `uTrade`、`price` 為 `isenum(v, { gt: 0 })`(不收 `'0x10'`、`Infinity`).
5. **R-ORDERPARAM-05 送單之數值為轉換值**:`opBinaContractPlaceProtection` 之 `quantity`、`priceStopLoss`、`priceTakeProfit` 經 `toPlainNum`:一般十進位寫法者與原輸入相同(字串去頭尾空白;數字之 String 為一般十進位者回原數字);帶正負號、科學記號、省略整數或小數部分者展開為一般十進位字串,十進位逐位搬移、不經浮點.`opBinaContractMarketEntry` 之 `qty` 以 `cdbl` 轉為數字後送出(既有),數字之指數形由 SDK(`@binance/common` 之 `normalizeScientificNumbers`,REST 請求一律套用)展開為一般十進位,不另轉;字串一律不經 SDK 展開,故收字串而原樣送出之站點須自行轉換.
6. **R-ORDERPARAM-06 送單後不以原生錯誤結束**:送單後之處理(成交量截位、價格格式化、估值)所用之位數皆已於送單前判定而不會拋;其餘失敗以可辨識之 outcome 回報(`BUY_UNPROTECTABLE`、`OCO_FAILED`、`ENTERED_*`、`ENTERED_PARTIAL_UNKNOWN`).
7. **R-ORDERPARAM-07 送單之數量與價格以十進位計算**:由本套件算出而送交易所之數量與價格,其乘除與截位、捨入一律以十進位定點(BigInt)計算,不經浮點之乘除與捨入;單一實作 `src/checkOrderParams.mjs` 之 `decOf`、`decMul`、`decAdd1`、`decGt`、`decDivInt`、`decStr`(`DEC_ONE`),送單之兩式 `calcFloorQty(num, den, d)`(數量:`num ÷ den` 向下取整至 d 位,商恰落在步長上者不少 1 個步長)與 `calcProtectPrice(r, sign, num, den, d)`(止盈止損價:`(1 + sign × r) × num ÷ den` 四捨五入至 d 位,恰為半數者進位);輸入先經 `toPlainNum`(任何有效數字寫法皆同一實作).`calcContractQuantity` 之放大(`toBig`:十進位放大至 8 位小數,逾 8 位者第 8 位四捨五入,同舊之設計)與格式化(`decStr`)、`checkContractBounds` 之上限比較共用同一組函數.`opBinaSpotLimit` 之限價取至 `digPrice` 位後須 > 0(`invalid price: must be a positive number after rounding to st.digPrice decimals`,送任何請求之前);`opBinaSpotMarket` 之成交金額 `cummulativeQuoteQty` 非有效數字(`isenum` 不成立)⇒ `BUY_UNPROTECTABLE`(止盈止損價無從以十進位計算).取位本身(`dig(price, digPrice)`、`dig(uTrade, 2)`)為字串之指數搬移,十進位精確,不在本條之改動範圍(見下表).

**盤點指令**:`git grep -n "isp0int" -- src`(應為 0);`git grep -n "get(st, 'dig" -- src`(皆包在 `checkDigits(` 內);`git grep -n "checkDigits(\|readOptNum(\|toPlainNum(" -- src`;`git grep -n "newOrder(\|newAlgoOrder(\|orderListOco(\|orderListOtoco(" -- src`(送單站點 6 處:SpotMarket 2、SpotLimit 1、Market 1、MarketEntry 1、placeBinaProtect 1).規則 7:`git grep -n "Math.floor\|Math.round\|Math.ceil\|10 \*\*\|1e8\|dig(" -- src`(列出之 `dig(` 為取位或回傳用,見下表;`Math.floor`、`Math.round`、`Math.ceil`、`10 **` 於 src 應為 0(`Math.abs`、`Math.min` 等不在本類),`1e8` 只見於註解);`git grep -n "\* cdbl\|cdbl([^)]*) \*\|/ cdbl\|/ qtyRaw\|Number([^)]*) [*/]" -- src`(浮點乘除之站點,見下表);`git grep -n "calcFloorQty(\|calcProtectPrice(\|decDivInt(\|decStr(\|decOf(" -- src`(送單之十進位計算站點 SpotLimit 3、SpotMarket 3、Market 2,`calcContractQuantity` 2,`checkContractBounds` 3).

**站點全集**(送單前後使用數量、價格、位數之處;2026-12-12 盤點):

| 站點 | 參數 | 判定或轉換 | 時點 | 狀態 |
|---|---|---|---|---|
| `opBinaSpotMarket` | `st.digPrice`、`st.digSpotQuantity` | `checkDigits` | 送單前 | 已套 |
| 同上 | OCO 數量 `calcFloorQty(executedQty, 1, digSpotQuantity)`、OCO 價 `calcProtectPrice(r, ±1, cummulativeQuoteQty, executedQty, digPrice)` | 位數已於送單前判定,不拋;零成交判定之後才計算;截位後為 0 或成交金額非有效數字 ⇒ `BUY_UNPROTECTABLE` | 買入之後 | 已套(位數前置;十進位,規則 7;修前之 `truncQty` 對非一般寫法退回浮點、OCO 價以浮點均價相乘) |
| `opBinaSpotLimit` | `st.digPrice`、`st.digSpotQuantity` | `checkDigits` | 送單前 | 已套 |
| 同上 | 數量 `calcFloorQty(uTrade, price, digSpotQuantity)`、止盈止損價 `calcProtectPrice(r, ±1, price, 1, digPrice)`;限價取位後須 > 0 | 十進位截位與四捨五入(規則 7) | 送單前 | 已套(排程第 1106 項;修前為浮點 `floor(q × 10^d) / 10^d` 與浮點之積再 `dig`) |
| `opBinaContractMarket` | `uTrade`、`st.uTrade`、`st.notional`、`st.quantityLow`、`st.digPrice`、`st.digContractQuantity` | `isenum`、`readOptNum`、≥ 0.01、`checkDigits` | 送任何請求前 | 已套 |
| 同上 | 止盈止損價 `calcProtectPrice(r, ±idir, markPrice, 1, digPrice)`(`opBinaContractMarketUnits` 同一段)、數量 `calcContractQuantity` | 位數已判定;於數量求得後計算,計算失敗 ⇒ `NOT_ENTERED{mark}`、`quantityInvalid` | 進場單前(帳戶設定之後) | 已套(止盈止損價為十進位,規則 7;修前為浮點之積再 `dig`) |
| 同上 | 進場後之 `executedQty`、`minPos`、`uCost = dig(·, 2)` | 交易所之值,固定 2 位 | 進場之後 | 不適用(無使用者給之位數) |
| `opBinaContractMarketUnits` | `st.digPrice`(數量見 R-UNITS) | `checkDigits` | 送任何請求前 | 已套 |
| `calcContractQuantity` | `uTrade`、`price`、`digContractQuantity`、`opt.quantityLow`、`opt.notional` | `isenum{gt:0}`、`checkDigits`、`readOptNum` | — | 已套 |
| 同上 | 放大 `toBig`(金額、價格、名義至 8 位小數)、數量之格式化 `toQuantity` | `decDivInt(…, DEC_ONE, 8, true)`、`decStr(k, d)` | — | 已套(規則 7;修前為 `Math.round(Number(v) × 1e8)` 與 `dig(Number(k) / Number(D), d)`) |
| `getContractRule` | `st.digContractQuantity` | `checkDigits`(訊息與前相同) | 送任何請求前 | 已套 |
| `opBinaContractPlaceProtection` | `quantity`、`priceStopLoss`、`priceTakeProfit` | `isenum` > 0 → `toPlainNum` | 送單前 | 已套 |
| `opBinaContractMarketEntry` | `qty` | `isenum` > 0 → `cdbl(qty)`(數字;指數形由 SDK 展開) | 送單前 | 已套(既有,本輪未改;同類盤點以測試釘住) |
| `placeBinaProtect` | `quantity`、`triggerPrice` | 送出呼叫端之轉換值;同 ID 舊單以 `sameQty` 比對 | — | 不適用(呼叫端已轉換;無 `throw`,網路呼叫皆在 try 內) |
| `reconcileBinaOrder`、`readBinaLeg` | `origQty`、`executedQty` | 只比對 | 送單後 | 不適用(無 `throw`,網路呼叫皆在 try 內) |

**規則 7 之同類站點**(「數量或價格以浮點相乘除、乘 10^d 後取整或截位、或浮點之積再取位」之全部站點;判準:改變送出內容者改,只供回傳或判定而不送出者刻意不套;2026-12-12 以上列盤點指令盤點):

| 站點 | 寫法 | 送出? | 狀態 |
|---|---|---|---|
| `opBinaSpotLimit` 數量 | `floor(uTrade ÷ price × 10^d) ÷ 10^d` | 是(`workingQuantity`、`pendingQuantity`) | 已套(EB-D6) |
| `opBinaSpotLimit` 止盈止損價 | `dig((1 ± r) × price, digPrice)` | 是(四個價格) | 已套 |
| `opBinaSpotMarket` OCO 數量 | `truncQty`:一般寫法為字串截位,其餘退回 `floor(cdbl(q) × 10^d) ÷ 10^d` | 是(`quantity`) | 已套(單一實作,不再分兩路) |
| `opBinaSpotMarket` 止盈止損價 | `dig((1 ± r) × (uCost ÷ qtyRaw), digPrice)` | 是(三個價格) | 已套 |
| `opBinaContractMarket`(含 MarketUnits)止盈止損價 | `dig((1 ± idir × r) × markPrice, digPrice)` | 是(兩腳 `triggerPrice`) | 已套 |
| `calcContractQuantity` 放大與格式化 | `Math.round(Number(v) × 1e8)`、`dig(Number(k) ÷ Number(D), d)` | 是(進場數量) | 已套 |
| 取位 `dig(price, digPrice)`(SpotLimit)、`dig(uTrade, 2)`(SpotLimit、SpotMarket、Market) | wsemi `dig`:lodash `round` 以字串之指數搬移(十進位精確)後 `toFixed` | 是 | 刻意不套(取位本身十進位精確;`toFixed` 於位數 ≳ 17 時印出二進位展開之末位,逾交易所精度,已記回饋予 wsemi) |
| `opBinaSpotMarket` 回傳之均價 `priceStart = uCost ÷ qtyRaw` | 浮點相除 | 否(回傳與 `BUY_UNPROTECTABLE` 之判定) | 刻意不套(不送出;送出之價格另以十進位計算) |
| `opBinaContractMarket` 回傳之 `uCost = dig(markPrice × executedQty, 2)`、MarketUnits 之 `uTrade = dig(bu.notional, 2)` | 浮點相乘再取位 | 否(回傳之估值) | 刻意不套(不送出) |
| `checkContractBounds` 之試算價 `2 × minNotional × (1 + buffer) ÷ stepSize` | 浮點 | 否(只為求最小合法數量之試算,結果以十進位比較) | 刻意不套(不送出;不影響比較之精確) |
| MarketUnits 之上限判定 `unit.notional > unit.maxNotional`、`Number(quantity) > maxQty` | 浮點比較 | 否 | 不在本類(比較,非乘 10^d 取整) |
| `calcContractQuantity` 之下限判定 `Number(quantity) < quantityLow` | 浮點比較 | 否(判定是否拒) | 不在本類(比較;有效位數逾約 15 且數量與 `quantityLow` 之差在浮點誤差內者可能誤判,見已知限制 (6)) |
| MarketUnits 之數量(`calcBaseUnitQuantity`,`w-trade-backtest`) | 該套件之十進位定點 | 是 | 不適用(他套件;已為十進位,R-UNITS) |

**已知限制**:(1) 已解(排程第 1106 項,規則 7):`opBinaSpotLimit` 之數量原以浮點截位而可能少 1 個步長;(2) 已解(同上):`calcContractQuantity` 之數量字串原由 `Number(k) / Number(D)` 格式化,位數逾約 15 時末位不精確;(3) 位數上界取 100 而非交易所之實際精度(見規則 2):位數大於交易所精度者,現貨市價於**買入成交之後**以超精度之數量或價格掛 OCO 而被交易所拒(`OCO_FAILED`,部位未受保護),合約市價之 `st.digPrice` 超精度者於**進場之後**掛止損止盈被拒(既有;修前亦然;交易所之拒係依其精度與跳動單位之規則推定,未連網實測;送單前無從得知各標的之精度而不連網);(4) 標記價極小(小於 5e-9,放大至 8 位小數後為 0)時除以 0,於標記價之後之定量失敗(`NOT_ENTERED{mark}`、`quantityInvalid`;`calcContractQuantity` 直接呼叫時拋原生 `RangeError`,本函數未匯出),不於送單前拒(既有;修前亦然);`uTrade` 極大(約 ≥ 1.8e300)者修前於放大時溢位而於本機失敗,規則 7 之後照算(數量逾交易所上限者由交易所拒),價格極大者數量為 0 而於本機拒;(5) 小數位數以 100 為上界(規則 2)而取位之 `dig` 於位數 ≳ 17 時印出二進位展開之末位(如 `dig(0.1, 20)` 為 `'0.10000000000000000555'`),送出之限價即此字串,數量與止盈止損價以此送出之值精確計算;逾交易所精度者由交易所拒(同 (3));(6) 取位後為 0 之值不於送單前拒(既有;修前亦然;排程第 1106 項之外審指出,待裁示):`opBinaSpotLimit` 之數量截位後為 0(如 `uTrade` 6、`price` 10000、2 位送 `0.00`)照送 OTOCO(交易所整筆拒、不成交),止盈止損價四捨五入後為 0(價格遠小於 `digPrice` 之最小跳動)者,現貨限價照送 OTOCO,現貨市價於**買入之後**照掛價格為 0 之 OCO(如成交量 `0.29`、成交金額 `1e-300`,止盈止損皆 `0.00`;均價之浮點值下溢為 0 者則由「均價須大於 0」之守衛歸 `BUY_UNPROTECTABLE`),合約市價於**進場之後**掛止損止盈而被拒(後兩者部位未受保護,同 (3) 之設定與標的精度不符);`calcContractQuantity` 之 `quantityLow` 判定以 `Number(quantity)` 浮點比較,有效位數逾約 15 且數量與門檻之差在浮點誤差內者可能誤判(實務之位數不受影響).

**測試**:`test/unit-checkOrderParams.test.mjs`(位數之有效與無效全集、`readOptNum`、`toPlainNum` 對獨立之 BigInt oracle 隨機 4000 字串與 3000 數字、負號保留)、`test/unit-calcContractQuantity.test.mjs`(EB-D2、EB-D5、opt 門檻;有效位數 0～8 之口數對精確整數算式;0～1(含 1)之 `uTrade`、`notional` 照常計算與補量)、`test/api-binaFakeOrderParams.test.mjs`(EB-D1～EB-D4;MarketEntry 之指數形數量經 SDK 展開之依賴契約;以假伺服器記錄請求,無效即 0 次請求且訊息固定;有效值之下單內容;`uTrade` 恰等於 `st.uTrade` 不拒)、`test/unit-calcContractUnitsQuantity.test.mjs`(`getContractRule` 之位數訊息).規則 7:`test/api-binaFakeOrderDecimal.test.mjs`(以假伺服器記錄送出之內容:SpotLimit 商恰落在步長上之案以 BigInt 系統搜得 12 組另加任務書之 3 組、位數 16 與 20、限價取位後為 0 拒且 0 次請求、止盈止損之半數案;SpotMarket 成交量之非一般寫法與前導 0、止盈止損之半數案、成交金額非有效數字 ⇒ `BUY_UNPROTECTABLE`、成交金額與均價小於 1 者照常掛 OCO、均價之浮點值下溢為 0 者 ⇒ `BUY_UNPROTECTABLE`(後兩者為變異補案);Market 與 MarketUnits 多空之止盈止損半數案;各案附「修前寫法與十進位不同」之前提斷言)、`test/unit-checkOrderParams.test.mjs`(定點函數之定值〔含指數使小數位數恰為 0 與 -1 者、`decDivInt` 未給 `bHalfUp` 為截位〕、`decDivInt` 對獨立 oracle 之固定種子隨機 6000 次含恰落在步長上與恰為半數者、`calcFloorQty`／`calcProtectPrice` 對 oracle 且修前浮點寫法只在界上相差恰 1 個步長或跳動)、`test/unit-calcContractQuantity.test.mjs`(放大逾約 3.4e7 與位數 16、20、逾 8 位小數之四捨五入).修前紅:以 `git archive HEAD src` 之鏡像跑三檔,新增 12 案皆紅(9 案斷言失敗、3 案為新匯出不存在之 `TypeError`).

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
6. **R-UNITS-06 不影響依金額定量**:以單位數定量之加入不改 `opBinaContractMarket`、`calcContractQuantity`、`checkUTradeNotional` 之行為、回傳、請求與錯誤;其錯誤之 `state` 不帶 `unit`.(其後 R-ORDERPARAM 改了三者之參數判定與訊息,有效輸入之請求與回傳不變;再後 R-ORDERPARAM-07 改送單之數量與止盈止損價為十進位計算,只商恰落在步長上、積恰為半數、與步長或半數之差在浮點誤差內(如 10.00000011 ÷ 10.00000001 取 8 位,舊為 `1.00000001`)或位數逾約 15 等界上之值不同.)

**盤點指令**:`git grep -n "w-trade-backtest" -- src toolg`(src 只在 `src/calcContractUnitsQuantity.mjs` 之兩個動態 `import()`;toolg 只在 `gDistRollup.mjs` 之 external 兩列,兩者逐字相同);`git grep -n "runContractMarket" -- src`(呼叫端:Market、MarketUnits;內部用,不列入聚合入口).

**站點判準**:動態載入之路徑 ⊆ external 之列(測試以掃描斷言);判定交 `buildBaseUnitNotional`(已套:`opt.rule`、`opt.buffer`、可計算性);刻意不套:`getContractRule`、`getContractRuleFromSymbol` 之欄位檢測(訊息名稱,見 4).

**已知限制**:可計算性依回測套件之「以價格 1 試算」:於價格 1 不可計算而於實際價格可計算之極端規則(如步長小於約 `2.4e-15` 而最小名義價值 20)亦拒,與回測套件一致;由 st 轉成之規則不可計算時訊息名稱為 `opt`;`w-trade-backtest` 若日後於 `package.json` 加 `exports` 而不含 `src/` 之深層路徑,載入即失敗(由 R-UNITS-02 之錯誤揭露);相依為 `^1.1.71`,回測套件之次版或修補版改算法時線上數量隨之(與回測同步為本設計之目的,版本由全庫連動升版管理).

**打包之驗證**(改 `toolg/gDistRollup.mjs`、`src/calcContractUnitsQuantity.mjs` 之載入,或升 rollup／w-package-tools 時):以 `gDistRollup.mjs` 之複本(只改 `fdTar` 至 `./tmp/`)打包,於 `./tmp/` 建擺放(打包檔之複本＋不同狀態之 `node_modules/w-trade-backtest`),以 `require` 載入打包檔各跑一次依金額與依單位數定量:包裝檔(記 `import.meta.url` 且改其結果)⇒ 新入口之結果隨之;缺檔、無預設匯出 ⇒ 新入口拋 unavailable 且請求 0 次、舊入口照常.作法與 2026-11-18 之結果見 `sgud/exp/experience.md`.

**測試**:`test/unit-calcContractUnitsQuantity.test.mjs`(對照表十列、獨立之整數算式〔對照表、邊界價、隨機 2000 組〕、預設緩衝與文件同源、數量字串與既有格式化相同、兩個規則轉換、判定與訊息 = `buildBaseUnitNotional`、緩衝 ≤ 1、`maxQty`／`symbol`、`units`／上限之數字字串與轉換、上限之下界之精確比較、載入之函數即已安裝之檔、動態載入路徑 ⊆ external)、`test/api-binaFakeMarketUnits.test.mjs`(成功路徑多空、數字字串之輸入、兩入口之請求序列相同、對照表十列與隨機標記價之送出數量、每單名目與單位數與單筆數量之上限〔送單前之下界與標記價後之比較〕、規則與標的之綁定、商品資訊之端到端、出場數量、部分成交、`opt.rule` 與 `opt.buffer`、不用 `st.uTrade`、檢測先於請求、計算失敗、帳戶設定後之失敗、時限、在途共用之三種次序)、`test/api-binaFakeNoBaseUnit.test.mjs`(子行程以解析鉤子擋下或包裝兩檔:依金額定量照常、依單位數定量拋明確之錯誤且請求 0 次、預設緩衝明傳)、`test/api-binaFakeMatrix.test.mjs`(MarketUnits 之 15 站 × 28 結果)、`test/api-binaFakeClient.test.mjs` T64(MarketUnits 列入全部操作).
