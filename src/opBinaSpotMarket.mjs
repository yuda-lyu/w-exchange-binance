import get from 'lodash-es/get.js'
import cdbl from 'wsemi/src/cdbl.mjs'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { calcFloorQty, calcFloorQtyStep, calcProtectPrice, calcProtectPriceStep, decIsZero, isBelowMinNotional, readOptDigits, readSymbolRule } from './checkOrderParams.mjs'
import { BinaOpError, sendBina, shapeObj, toBinaOpError } from './classifyBinaErr.mjs'
import formatBinaTime from './formatBinaTime.mjs'
import { getBinaSpotClient } from './getBinaClient.mjs'


//現貨之自訂ID限制為^[a-zA-Z0-9-_]{1,36}$, tdid不含底線
let REG_TDID_SPOT = /^[A-Za-z0-9-]{1,30}$/


let STATUS_TERMINAL = ['CANCELED', 'EXPIRED', 'REJECTED', 'EXPIRED_IN_MATCH']


/**
 * 現貨市價買入後掛止盈止損(OCO)
 *
 * 僅第一階段: 依forTest選端點與金鑰(預設測試端點), 帶自訂ID, 錯誤帶execState; 現貨未實測, 未知回查與冪等規則屬第二階段, 不宣稱與合約同級
 * err.outcome: BUY_FAILED(買入失敗或未知, err.execState區分), BUY_ZERO_FILL(零成交), BUY_UNPROTECTABLE(已買入而數量或金額不足以掛OCO: 成交量截位後為0、止盈價或止損價取位後為0、或成交金額cummulativeQuoteQty非有效數字, err.execState為'executed'), OCO_FAILED(已買入而OCO失敗, err.execState為'executed', err.state.buy帶買入資訊, err.state.oco.execState區分OCO確定未掛或未知)
 * 狀態未知時呼叫端以err.state內之自訂ID自行查清, 不得盲目重送
 * 成交均價於買入後才知, 故止盈止損價取位為0只能於買入後判定(歸BUY_UNPROTECTABLE, 不送OCO), 不能於買入前拒
 *
 * @param {Object} st 設定物件, 用binance.basePathSpot、basePathSpotTest、apiSpot、apiSpotTest; digPrice、digSpotQuantity須為0~100之有效整數(無效即於送任何請求之前拋; 給了opt.symbolRule時可不給, 給了仍須有效)
 * @param {Function} ott 時間函數
 * @param {String} tdid 交易識別字, ^[A-Za-z0-9-]{1,30}$, 實際ID為tdid_BUY、tdid_OCO
 * @param {Number|String} uTrade 下單金額(有效數字), 不低於6; 給了opt.symbolRule且有minNotional者不得低於minNotional(否則於送任何請求之前拋)
 * @param {Number|String} rTakeProfit 止盈比例, 大於0小於0.25; 止盈價 = (1 + rTakeProfit) × 成交金額 ÷ 成交量, 十進位四捨五入至digPrice位(給了opt.symbolRule者至tickSize之整數倍)
 * @param {Number|String} rStopLoss 止損比例, 大於0小於0.15; 止損價 = (1 - rStopLoss) × 成交金額 ÷ 成交量, 同上; OCO數量為成交量之十進位截位至digSpotQuantity位(給了opt.symbolRule者至stepSize之整數倍)
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), symbolRule(選填, 交易規則{tickSize,stepSize,minNotional}, 與交易所filters同語意, 全程十進位; 無效即於送任何請求之前以固定訊息拋, 見README)
 * @returns {Promise} resolve成功結果, reject BinaOpError
 */
let opBinaSpotMarket = async(st, ott, tdid, uTrade, rTakeProfit, rStopLoss, opt = {}) => {

    //check
    if (!isfun(ott)) {
        throw new Error(`invalid ott: must be a function`)
    }
    if (typeof tdid !== 'string' || !REG_TDID_SPOT.test(tdid)) {
        throw new Error(`invalid tdid: must be a string of 1 to 30 characters from A-Z a-z 0-9 -`)
    }

    //symbolRule, 選填之交易規則(R-ORDERPARAM-08), 給了而無效即於送任何請求之前以固定訊息拋; 給了時OCO之數量與價格依stepSize、tickSize之整數倍, st.digXxx不再決定送出之精度
    let rd = getOptReader('w-exchange-binance', opt)
    let symbolRule = readSymbolRule(rd.strict('symbolRule', null, () => true, 'an object'))
    let bRule = symbolRule !== null

    //params, 位數須為0~100之有效整數(R-ORDERPARAM), 於送單前判定, 其後只用轉換值(買入成交後之截位與OCO價格之格式化因而不會拋錯); 給了symbolRule時可不給(給了仍須有效)
    let digPrice = readOptDigits(get(st, 'digPrice'), 'st.digPrice', !bRule)
    let digSpotQuantity = readOptDigits(get(st, 'digSpotQuantity'), 'st.digSpotQuantity', !bRule)

    //check uTrade
    if (!isenum(uTrade) || cdbl(uTrade) < 6) {
        throw new Error(`invalid uTrade: must be a number not less than 6`)
    }
    uTrade = cdbl(uTrade)
    uTrade = dig(uTrade, 2)

    //minNotional, 市價買入之名義價值即下單金額, 買入前判定(買入後只判數量與價格取位, 不另以成交量 × 均價重判)
    if (bRule && isBelowMinNotional(symbolRule.minNotional, uTrade, 1)) {
        throw new Error(`invalid uTrade: must not be less than opt.symbolRule.minNotional`)
    }

    //check rTakeProfit
    if (!isenum(rTakeProfit) || cdbl(rTakeProfit) <= 0 || cdbl(rTakeProfit) >= 0.25) {
        throw new Error(`invalid rTakeProfit: must be a number greater than 0 and less than 0.25`)
    }
    rTakeProfit = cdbl(rTakeProfit)

    //check rStopLoss
    if (!isenum(rStopLoss) || cdbl(rStopLoss) <= 0 || cdbl(rStopLoss) >= 0.15) {
        throw new Error(`invalid rStopLoss: must be a number greater than 0 and less than 0.15`)
    }
    rStopLoss = cdbl(rStopLoss)

    //client
    let { client, SYMBOL, recvWindow } = getBinaSpotClient(st, rd)

    // let mode = 'long'

    let clientOrderIdBuy = `${tdid}_BUY`
    let listClientOrderId = `${tdid}_OCO`

    //市價購買
    let resBuy = null
    try {

        //newOrder
        resBuy = await sendBina(() => client.restAPI.newOrder({
            symbol: SYMBOL,
            side: 'BUY',
            type: 'MARKET',
            //用市價(USDT)買
            quoteOrderQty: uTrade,
            newClientOrderId: clientOrderIdBuy,
            recvWindow,
        }), (b) => shapeObj(b) && get(b, 'orderId', null) !== null && isestr(b.status) && isenum(b.executedQty) && b.clientOrderId === clientOrderIdBuy)
        // console.log('resBuy', resBuy)
        // resBuy {
        //   symbol: 'ETHUSDT',
        //   orderId: 53086303200,
        //   orderListId: -1,
        //   clientOrderId: 'vyGTQhuOX3tYOG16FQxuad',
        //   transactTime: 1764509493653,
        //   price: '0.00000000',
        //   origQty: '0.00006000',
        //   executedQty: '0.00006000',
        //   origQuoteOrderQty: '6.00000000',
        //   cummulativeQuoteQty: '5.50694220',
        //   status: 'FILLED',
        //   timeInForce: 'GTC',
        //   type: 'MARKET',
        //   side: 'BUY',
        //   workingTime: 1764509493653,
        //   fills: [
        //     {
        //       price: '91782.37000000',
        //       qty: '0.00006000',
        //       commission: '0.00000464',
        //       commissionAsset: 'BNB',
        //       tradeId: 5583330631
        //     }
        //   ],
        //   selfTradePreventionMode: 'EXPIRE_MAKER'
        // }

    }
    catch (err) {
        throw toBinaOpError(err, { name: 'opBinaSpotMarket', outcome: 'BUY_FAILED', state: { tdid, buy: { status: 'failed', clientOrderId: clientOrderIdBuy } } })
    }

    //qtyRaw, 成交的數量, 判定有無買到一律用原始值
    let qtyRaw = cdbl(get(resBuy, 'executedQty', 0))

    //uCost, 成交消耗的總USDT
    let cqq = get(resBuy, 'cummulativeQuoteQty')
    let uCost = cdbl(get(resBuy, 'cummulativeQuoteQty', 0))
    // console.log('uCost', uCost)

    //price, 成交均價(回傳之priceStart與判定用; 送出之止盈止損價另以十進位計算), 用原始成交量算, 截位後之量會高估均價
    let price = 0
    if (qtyRaw > 0) {
        price = uCost / qtyRaw
    }
    // console.log('price', price)

    //零成交: 沒買到不得回成功, 終局才算確定未成交, 其餘未知
    let buyInfo = { status: resBuy.status, clientOrderId: clientOrderIdBuy, orderId: String(get(resBuy, 'orderId', '')), executedQty: resBuy.executedQty, cummulativeQuoteQty: get(resBuy, 'cummulativeQuoteQty', ''), res: resBuy }
    if (!(qtyRaw > 0)) {
        throw new BinaOpError(`opBinaSpotMarket failed: BUY_ZERO_FILL`, {
            outcome: 'BUY_ZERO_FILL',
            execState: STATUS_TERMINAL.includes(resBuy.status) ? 'notExecuted' : 'unknown',
            state: { tdid, buy: buyInfo },
        })
    }

    //quantity, 掛OCO之數量: 成交量十進位截位至digSpotQuantity位(給了symbolRule者至stepSize之整數倍; 任何有效數字寫法皆同一實作, 浮點乘法會把0.29截成0.28而少保護, R-ORDERPARAM-07、08)
    let quantity = bRule ? calcFloorQtyStep(resBuy.executedQty, 1, symbolRule.step) : calcFloorQty(resBuy.executedQty, 1, digSpotQuantity)
    // console.log('quantity', quantity)

    //已買入但無法掛OCO(成交量截位後為0、成交金額缺或非有效數字、止盈止損價取位後為0): 已執行, 不得判未執行
    //止盈止損價: (1 ± 比例) × 成交金額 ÷ 成交量, 十進位四捨五入至digPrice位(給了symbolRule者至tickSize之整數倍), 均價極小而取位為0者不得送出價格0之OCO(R-ORDERPARAM-07、08)
    let priceTakeProfit = ''
    let priceStopLoss = ''
    let bProtect = !decIsZero(quantity) && uCost > 0 && price > 0 && isenum(cqq)
    if (bProtect) {
        priceTakeProfit = bRule ? calcProtectPriceStep(rTakeProfit, 1, cqq, resBuy.executedQty, symbolRule.tick) : calcProtectPrice(rTakeProfit, 1, cqq, resBuy.executedQty, digPrice)
        priceStopLoss = bRule ? calcProtectPriceStep(rStopLoss, -1, cqq, resBuy.executedQty, symbolRule.tick) : calcProtectPrice(rStopLoss, -1, cqq, resBuy.executedQty, digPrice)
        // console.log('priceTakeProfit', priceTakeProfit, 'priceStopLoss', priceStopLoss)
        bProtect = !decIsZero(priceTakeProfit) && !decIsZero(priceStopLoss)
    }
    if (!bProtect) {
        throw new BinaOpError(`opBinaSpotMarket failed: BUY_UNPROTECTABLE`, {
            outcome: 'BUY_UNPROTECTABLE',
            execState: 'executed',
            state: { tdid, buy: buyInfo },
        })
    }

    //有買到, 再掛止盈止損
    let resOco = null

    try {

        //orderListOco, 會上下兩張單, 有不同orderId, 但共用orderListId, 先成交的會自動取消另一邊單
        resOco = await sendBina(() => client.restAPI.orderListOco({

            symbol: SYMBOL,
            side: 'SELL',
            quantity,
            listClientOrderId,
            recvWindow,

            //止盈, 上方above
            aboveType: 'TAKE_PROFIT_LIMIT',
            abovePrice: priceTakeProfit, //限價
            aboveStopPrice: priceTakeProfit, //觸發價
            aboveTimeInForce: 'GTC', //有效直到取消

            //止損, 下方below
            belowType: 'STOP_LOSS',
            // belowPrice: priceStopLoss, //不須給限價, 達觸發價就用市價賣
            belowStopPrice: priceStopLoss, //觸發價
            belowTimeInForce: 'GTC', //有效直到取消

        }), (b) => shapeObj(b) && get(b, 'orderListId', null) !== null && b.listClientOrderId === listClientOrderId && Array.isArray(b.orders) && b.orders.length >= 2)
        // console.log('resOco', resOco)
        // resOco {
        //   orderListId: 17235633322,
        //   contingencyType: 'OCO',
        //   listStatusType: 'EXEC_STARTED',
        //   listOrderStatus: 'EXECUTING',
        //   listClientOrderId: '1fgIGZXTo4USrPLGFug0XV',
        //   transactionTime: 1764509493718,
        //   symbol: 'ETHUSDT',
        //   orders: [
        //     {
        //       symbol: 'ETHUSDT',
        //       orderId: 53086303343,
        //       clientOrderId: 'llcoTzne1lPPtMC05uhJX7'
        //     },
        //     {
        //       symbol: 'ETHUSDT',
        //       orderId: 53086303344,
        //       clientOrderId: 'dkA6d5MdlyylMp7xcpiimV'
        //     }
        //   ],
        //   orderReports: [
        //     {
        //       symbol: 'ETHUSDT',
        //       orderId: 53086303343,
        //       orderListId: 17235633322,
        //       clientOrderId: 'llcoTzne1lPPtMC05uhJX7',
        //       transactTime: 1764509493718,
        //       price: '90864.55000000',
        //       origQty: '0.00006000',
        //       executedQty: '0.00000000',
        //       origQuoteOrderQty: '0.00000000',
        //       cummulativeQuoteQty: '0.00000000',
        //       status: 'NEW',
        //       timeInForce: 'GTC',
        //       type: 'STOP_LOSS_LIMIT',
        //       side: 'SELL',
        //       stopPrice: '90864.55000000',
        //       workingTime: -1,
        //       selfTradePreventionMode: 'EXPIRE_MAKER'
        //     },
        //     {
        //       symbol: 'ETHUSDT',
        //       orderId: 53086303344,
        //       orderListId: 17235633322,
        //       clientOrderId: 'dkA6d5MdlyylMp7xcpiimV',
        //       transactTime: 1764509493718,
        //       price: '93618.02000000',
        //       origQty: '0.00006000',
        //       executedQty: '0.00000000',
        //       origQuoteOrderQty: '0.00000000',
        //       cummulativeQuoteQty: '0.00000000',
        //       status: 'NEW',
        //       timeInForce: 'GTC',
        //       type: 'TAKE_PROFIT_LIMIT',
        //       side: 'SELL',
        //       stopPrice: '93618.02000000',
        //       workingTime: -1,
        //       selfTradePreventionMode: 'EXPIRE_MAKER'
        //     }
        //   ]
        // }

    }
    catch (err) {
        //整筆之execState為executed(買入已成交), OCO本身之狀態另列, 呼叫端不得因OCO被拒而當整筆未執行重買
        let e = toBinaOpError(err, { name: 'opBinaSpotMarket', outcome: 'OCO_FAILED', state: { tdid, buy: buyInfo, oco: { listClientOrderId } } })
        e.state.oco.execState = e.execState
        e.execState = 'executed'
        throw e
    }

    //id
    let id = get(resOco, 'orderListId', '')

    //time, 此時買入與OCO皆已成立, 呼叫端傳入之時間函數失敗不得讓結果遺失
    let time = ''
    try {
        time = formatBinaTime(ott, get(resOco, 'transactionTime'))
    }
    catch (err) {
        time = ''
    }

    //symbol
    let symbol = get(resOco, 'symbol', '')

    //r
    let r = {

        id,
        symbol,

        quantity,

        timeStart: time,
        priceStart: price,
        uTrade,
        uTradeReal: uCost,

        rTakeProfit,
        priceTakeProfit,

        rStopLoss,
        priceStopLoss,

        resBuy,
        resOco,

    }

    return r
}


export default opBinaSpotMarket
