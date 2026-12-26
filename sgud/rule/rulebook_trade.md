# 規則帳本:回查、進場、保護、取消與殘單

本檔為 `sgud/rule/rulebook.md` 之分冊(2026-12-12 拆出,各節逐字搬移、節號與標題不變);通則(盤點指令之執行處、站點判準之分類)與各條所在之檔見主檔之索引.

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

**規則**:`opBinaContractCancelResidualOrders` 依部位符號、腿量、腿齡與對腳判定,判不了不撤且回報;先列單後查部位;依字尾解析 `_SL`、`_TP`;各子操作只收入口讀得之端點與回調(`{ forceTest, onTrace }`),不傳呼叫端之 `opt`(R-STRICTOPT 規則 2).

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
