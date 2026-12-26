import { runContractMarket } from './opBinaContractMarket.mjs'


/**
 * 合約市價進場並掛止損止盈, 依單位數定量; 除定量方式外, 流程、失敗之err.outcome、err.execState、err.state與呼叫端義務皆同opBinaContractMarket(錯誤訊息之字首為opBinaContractMarketUnits)
 *
 * 進場數量 = units × q0(送單當下之標記價), q0為交易規則下之最小合法數量: q0 = k × stepSize, k = max(⌈minQty/stepSize⌉, ⌈minNotional×(1+buffer)/(標記價×stepSize)⌉), 即步長之整數倍、不小於最小數量、名義不低於minNotional×(1+buffer)之最小值
 * q0與數量字串由w-trade-backtest之calcBaseUnitQuantity求得, 交易規則與緩衝之有效性與可計算性由其buildBaseUnitNotional判定; 兩檔於本函數檢測輸入時才動態載入(經src/使用或經打包檔使用皆取已安裝之回測套件之檔), 載入失敗即拋且不送任何請求
 * 交易規則: opt.rule({stepSize,minQty,minNotional,maxQty?,symbol?}, 數值為數字或數字字串, 可由getContractRuleFromSymbol自商品資訊取得); 未給(undefined或null)則由設定物件轉成(getContractRule: stepSize = 10^-st.digContractQuantity、minQty = st.quantityLow、minNotional = st.notional, 三者皆須給)
 *   規則帶symbol時須等於st.symbol(不符即拋, 不送任何請求); 未帶者照收(呼叫端手給之規則不核標的)
 *   規則帶maxQty時: units × 最小合法數量(⌈minQty/stepSize⌉ × stepSize, 與價格無關)> maxQty即拋, 不送任何請求; 其後依標記價之數量超過即不送進場單(NOT_ENTERED, err.state.stage為mark, err.state.entry.reason為quantityExceeded)
 * 上限: opt.maxNotional(每單名目之上限, 必給, 有效數字〔數字或數字字串〕且大於0, 無預設)——
 *   送任何請求之前: units × minNotional × (1 + buffer)(每單名目之下界, 與價格無關)> maxNotional即拋(十進位精確比較, 恰等於者不拒);
 *   標記價取得後: 計畫名義(units × q0 × 標記價)超過即不送進場單(NOT_ENTERED, stage為mark, entry.reason為notionalExceeded, 計算值見err.state.unit);
 *   上限比較之名義以送單當下之標記價計, 實際成交名義(成交價 × 成交量)可能因滑價略高
 *   opt.maxUnits(選填, 有效整數〔數字或數字字串〕且大於等於1)—— units超過即拋, 不送任何請求
 * entry.reason為notionalExceeded或quantityExceeded者, 同一價位下必再被拒(非暫時性之失敗), 呼叫端勿自動重試; 讀取標記價失敗(entry.reason為null)才是暫時性
 * 不使用下單金額與st.uTrade; 止損止盈之數量一律為實際成交量(與opBinaContractMarket相同, 不以當時之價格重算)
 * units、opt.rule、opt.buffer、opt.maxNotional、opt.maxUnits、規則之可計算性(buildBaseUnitNotional之判定)與上述上限之下界皆於任何API呼叫前(含帳戶設定)檢測, 各鍵給了而無效即拋(影響下單數量, 不視為未給);
 *   數字類之輸入收數字或數字字串, 通過即轉為Number後使用(定量資訊所記為轉換值);
 *   依標記價計算失敗(如格數超過安全整數、標記價非正)時為NOT_ENTERED(err.state.stage為mark, err.state.entry.reason為quantityInvalid), 不送進場單
 * err.state.unit與成功回傳之unit記本次之定量資訊: { units, rule, buffer, maxNotional, maxUnits, k, q0, n0, quantityStr, notional }(未及定量者k以下為null)
 * 只支援雙向持倉(進場帶positionSide, 同opBinaContractMarket); 所需保證金隨單位數與價格而變, 呼叫端估本金時以units × q0 × 標記價之近期高值計
 *
 * 給了opt.symbolRule時(R-ORDERPARAM-08): 止盈止損價依tickSize之整數倍取位; 數量仍由opt.rule求得, 再向下截至stepSize之整數倍(stepSize與規則之stepSize相同者逐位不變, 較大者數量變小且units × 最小合法數量之語意不再成立, 截位為0 ⇒ NOT_ENTERED, entry.reason為quantityInvalid; err.state.unit仍記規則求得之值); minNotional給了時數量 × 標記價不足 ⇒ NOT_ENTERED(entry.reason為notionalInsufficient)
 * 未給symbolRule時止盈價或止損價取位後為0 ⇒ NOT_ENTERED(entry.reason為protectPriceInvalid), 同opBinaContractMarket
 *
 * 成功回傳之欄位同opBinaContractMarket, 末尾另帶units與unit; 其中uTrade為計畫名義(數量 × 標記價, 2位小數; 部分成交而成功回傳時仍為全量之計畫值, 實際以uTradeReal為準), opBinaContractMarket之uTrade則為輸入之下單金額
 *
 * @param {Object} st 設定物件, digPrice須為0~100之有效整數(無效即於送任何請求之前拋; 給了opt.symbolRule時可不給, 給了仍須有效)
 * @param {Function} ott 時間函數
 * @param {String} mode 'long'或'short'
 * @param {String} tdid 交易識別字, ^[.A-Z:/a-z0-9-]{1,30}$
 * @param {Number|String} units 單位數, 有效整數(數字或數字字串)且大於等於1
 * @param {Number|String} rTakeProfit 止盈比例, 大於0小於0.25; 止盈止損價之算法同opBinaContractMarket(十進位四捨五入至digPrice位; 給了opt.symbolRule者至tickSize之整數倍)
 * @param {Number|String} rStopLoss 止損比例, 大於0小於0.15
 * @param {Object} opt 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), maxNotional(必給)、maxUnits、rule(交易規則, 預設由st轉成)、buffer(名義門檻之緩衝比例, 有效數字且介於0與1, 預設BUFFER_DEFAULT即0.1)、symbolRule(選填, 交易規則{tickSize,stepSize,minNotional}, 見上與README), 其餘同opBinaContractMarket(forceTest, setLever, setCrossMargin, setDualSide, entryDeadlineMs, onTrace; 前五者給了而無效亦於送任何請求之前拋)
 * @returns {Promise} resolve成功結果, reject BinaOpError
 */
let opBinaContractMarketUnits = async(st, ott, mode, tdid, units, rTakeProfit, rStopLoss, opt = {}) => {
    return runContractMarket(true, st, ott, mode, tdid, units, rTakeProfit, rStopLoss, opt)
}


export default opBinaContractMarketUnits
