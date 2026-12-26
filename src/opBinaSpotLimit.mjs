import get from 'lodash-es/get.js'
import cdbl from 'wsemi/src/cdbl.mjs'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import { calcFloorQty, calcFloorQtyStep, calcProtectPrice, calcProtectPriceStep, calcRoundStep, decIsZero, isBelowMinNotional, readOptDigits, readSymbolRule } from './checkOrderParams.mjs'
import { sendBina, shapeObj, toBinaOpError } from './classifyBinaErr.mjs'
import formatBinaTime from './formatBinaTime.mjs'
import { getBinaSpotClient } from './getBinaClient.mjs'


//現貨之自訂ID限制為^[a-zA-Z0-9-_]{1,36}$, tdid不含底線, 字尾_OTOCO另占6字元
let REG_TDID_SPOT = /^[A-Za-z0-9-]{1,30}$/


/**
 * 現貨限價買入並帶止盈止損(OTOCO)
 *
 * 僅第一階段: 依forTest選端點與金鑰(預設測試端點), 帶自訂ID, 錯誤帶execState; 現貨未實測, 未知回查與冪等規則屬第二階段, 不宣稱與合約同級
 * 狀態未知時拋BinaOpError(err.outcome='OTOCO_FAILED', err.execState='unknown', err.state.listClientOrderId), 呼叫端以該ID自行查清, 不得盲目重送
 *
 * @param {Object} st 設定物件, 用binance.basePathSpot、basePathSpotTest、apiSpot、apiSpotTest; digPrice、digSpotQuantity須為0~100之有效整數(無效即於送任何請求之前拋; 給了opt.symbolRule時可不給, 給了仍須有效)
 * @param {Function} ott 時間函數
 * @param {String} tdid 交易識別字, ^[A-Za-z0-9-]{1,30}$, 實際ID為tdid_OTOCO
 * @param {Number|String} price 限價(有效數字), 取至digPrice位(四捨五入; 給了opt.symbolRule者取至tickSize之整數倍)後須大於0, 否則於送任何請求之前拋; 數量為下單金額 ÷ 限價之十進位截位(給了opt.symbolRule者截至stepSize之整數倍), 截位後須大於0, 否則於送任何請求之前拋; 止盈止損價為(1 ± 比例) × 限價之十進位四捨五入(給了opt.symbolRule者取至tickSize之整數倍)
 * @param {Number|String} uTrade 下單金額(有效數字), 不低於6
 * @param {Number|String} rTakeProfit 止盈比例, 大於0小於0.25
 * @param {Number|String} rStopLoss 止損比例, 大於0小於0.15
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), symbolRule(選填, 交易規則{tickSize,stepSize,minNotional}, 與交易所filters同語意: 價格依tickSize之整數倍四捨五入、數量依stepSize之整數倍向下截位, 全程十進位; minNotional給了時數量 × 限價不足即於送任何請求之前拋; 無效即以固定訊息拋, 見README)
 * @returns {Promise} resolve成功結果, reject BinaOpError
 */
let opBinaSpotLimit = async(st, ott, tdid, price, uTrade, rTakeProfit, rStopLoss, opt = {}) => {

    //check
    if (!isfun(ott)) {
        throw new Error(`invalid ott: must be a function`)
    }
    if (typeof tdid !== 'string' || !REG_TDID_SPOT.test(tdid)) {
        throw new Error(`invalid tdid: must be a string of 1 to 30 characters from A-Z a-z 0-9 -`)
    }

    //symbolRule, 選填之交易規則(R-ORDERPARAM-08), 給了而無效即於送任何請求之前以固定訊息拋; 給了時送出之內容依tickSize、stepSize之整數倍, st.digXxx不再決定送出之精度
    let rd = getOptReader('w-exchange-binance', opt)
    let symbolRule = readSymbolRule(rd.strict('symbolRule', null, () => true, 'an object'))
    let bRule = symbolRule !== null

    //params, 位數須為0~100之有效整數(R-ORDERPARAM), 於送單前判定, 其後只用轉換值; 給了symbolRule時可不給(給了仍須有效)
    let digPrice = readOptDigits(get(st, 'digPrice'), 'st.digPrice', !bRule)
    let digSpotQuantity = readOptDigits(get(st, 'digSpotQuantity'), 'st.digSpotQuantity', !bRule)

    //check
    if (!isenum(price) || cdbl(price) <= 0) {
        throw new Error(`invalid price: must be a positive number`)
    }
    if (bRule) {
        //限價取至tickSize之整數倍(十進位, 取自輸入原值, 不經浮點), 取位為0即拒
        price = calcRoundStep(price, symbolRule.tick)
        if (decIsZero(price)) {
            throw new Error(`invalid price: must be a positive number after rounding to opt.symbolRule.tickSize`)
        }
    }
    else {
        price = cdbl(price)
        price = dig(price, digPrice)
        if (!(cdbl(price) > 0)) {
            throw new Error(`invalid price: must be a positive number after rounding to st.digPrice decimals`)
        }
    }

    //check uTrade
    if (!isenum(uTrade) || cdbl(uTrade) < 6) {
        throw new Error(`invalid uTrade: must be a number not less than 6`)
    }
    uTrade = cdbl(uTrade)
    uTrade = dig(uTrade, 2)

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

    //priceTakeProfit, 下單設定止盈價格(USDT): (1 + rTakeProfit) × 限價, 十進位四捨五入至digPrice位(給了symbolRule者至tickSize之整數倍, R-ORDERPARAM-07、08)
    //止盈止損價恆不為0: 限價取位後 ≥ 1個跳動, 止損比例 < 0.15 故 (1 - r) × 限價 ≥ 0.85個跳動, 四捨五入後 ≥ 1個跳動, 故不另判(R-ORDERPARAM-08)
    let priceTakeProfit = bRule ? calcProtectPriceStep(rTakeProfit, 1, price, 1, symbolRule.tick) : calcProtectPrice(rTakeProfit, 1, price, 1, digPrice)
    // console.log('priceTakeProfit', priceTakeProfit)

    //priceStopLoss, 下單設定止損價格(USDT): (1 - rStopLoss) × 限價, 同上
    let priceStopLoss = bRule ? calcProtectPriceStep(rStopLoss, -1, price, 1, symbolRule.tick) : calcProtectPrice(rStopLoss, -1, price, 1, digPrice)
    // console.log('priceStopLoss', priceStopLoss)

    // let mode = 'long'

    //quantity, 須調整至最小購買數量: 下單金額 ÷ 限價, 十進位截位至digSpotQuantity位(給了symbolRule者至stepSize之整數倍; 商恰落在步長上者不少1個步長, R-ORDERPARAM-07、08)
    let quantity = bRule ? calcFloorQtyStep(uTrade, price, symbolRule.step) : calcFloorQty(uTrade, price, digSpotQuantity)
    // console.log('quantity', quantity)

    //截位後為0即拒(送出數量0之OTOCO必被交易所拒, 於送任何請求之前拋)
    if (decIsZero(quantity)) {
        throw new Error(bRule ? `invalid quantity: must be greater than 0 after truncating to opt.symbolRule.stepSize` : `invalid quantity: must be greater than 0 after truncating to st.digSpotQuantity decimals`)
    }

    //minNotional, 數量 × 限價不足即拒(恰等於不拒)
    if (bRule && isBelowMinNotional(symbolRule.minNotional, quantity, price)) {
        throw new Error(`invalid quantity: price times quantity must not be less than opt.symbolRule.minNotional`)
    }

    //orderListOtoco
    let listClientOrderId = `${tdid}_OTOCO`
    let res = null
    try {
        res = await sendBina(() => client.restAPI.orderListOtoco({

            symbol: SYMBOL,
            listClientOrderId,
            recvWindow,

            //工作單, 現貨限價買入
            workingType: 'LIMIT',
            workingSide: 'BUY',
            workingPrice: price, //掛單買入價
            workingQuantity: quantity,
            workingTimeInForce: 'GTC',

            //出場單, 同一方向SELL, 數量要<=實際持倉
            pendingSide: 'SELL',
            pendingQuantity: quantity,

            //止盈, 上方pendingAbove
            pendingAboveType: 'TAKE_PROFIT_LIMIT',
            pendingAbovePrice: priceTakeProfit, //限價
            pendingAboveStopPrice: priceTakeProfit, //觸發價
            pendingAboveTimeInForce: 'GTC', //有效直到取消

            //止損, 下方pendingBelow
            pendingBelowType: 'STOP_LOSS_LIMIT',
            pendingBelowPrice: priceStopLoss, //限價
            pendingBelowStopPrice: priceStopLoss, //觸發價
            pendingBelowTimeInForce: 'GTC', //有效直到取消

        }), (b) => shapeObj(b) && get(b, 'orderListId', null) !== null && b.listClientOrderId === listClientOrderId && Array.isArray(b.orders) && b.orders.length >= 3)
    }
    catch (err) {
        throw toBinaOpError(err, { name: 'opBinaSpotLimit', outcome: 'OTOCO_FAILED', state: { tdid, listClientOrderId } })
    }
    // console.log('res', res)
    // {
    //   orderListId: 17230397208,
    //   contingencyType: 'OTO',
    //   listStatusType: 'EXEC_STARTED',
    //   listOrderStatus: 'EXECUTING',
    //   listClientOrderId: 'ggajC7Gyp8nPCMFFxIH3gB',
    //   transactionTime: 1764489115511,
    //   symbol: 'ETHUSDT',
    //   orders: [
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830643,
    //       clientOrderId: 'jhsKDpFtev0AfW11YUJCrz'
    //     },
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830644,
    //       clientOrderId: '9r67wQO8gtY3VzrVZRHOFZ'
    //     },
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830645,
    //       clientOrderId: 'CWHHLfwM5pw8kAAgApe5DA'
    //     }
    //   ],
    //   orderReports: [
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830643,
    //       orderListId: 17230397208,
    //       clientOrderId: 'jhsKDpFtev0AfW11YUJCrz',
    //       transactTime: 1764489115511,
    //       price: '90000.00000000',
    //       origQty: '0.00006000',
    //       executedQty: '0.00000000',
    //       origQuoteOrderQty: '0.00000000',
    //       cummulativeQuoteQty: '0.00000000',
    //       status: 'NEW',
    //       timeInForce: 'GTC',
    //       type: 'LIMIT',
    //       side: 'BUY',
    //       workingTime: 1764489115511,
    //       selfTradePreventionMode: 'EXPIRE_MAKER'
    //     },
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830644,
    //       orderListId: 17230397208,
    //       clientOrderId: '9r67wQO8gtY3VzrVZRHOFZ',
    //       transactTime: 1764489115511,
    //       price: '85500.00000000',
    //       origQty: '0.00006000',
    //       executedQty: '0.00000000',
    //       origQuoteOrderQty: '0.00000000',
    //       cummulativeQuoteQty: '0.00000000',
    //       status: 'PENDING_NEW',
    //       timeInForce: 'GTC',
    //       type: 'STOP_LOSS_LIMIT',
    //       side: 'SELL',
    //       stopPrice: '85500.00000000',
    //       workingTime: -1,
    //       selfTradePreventionMode: 'EXPIRE_MAKER'
    //     },
    //     {
    //       symbol: 'ETHUSDT',
    //       orderId: 53077830645,
    //       orderListId: 17230397208,
    //       clientOrderId: 'CWHHLfwM5pw8kAAgApe5DA',
    //       transactTime: 1764489115511,
    //       price: '94500.00000000',
    //       origQty: '0.00006000',
    //       executedQty: '0.00000000',
    //       origQuoteOrderQty: '0.00000000',
    //       cummulativeQuoteQty: '0.00000000',
    //       status: 'PENDING_NEW',
    //       timeInForce: 'GTC',
    //       type: 'TAKE_PROFIT_LIMIT',
    //       side: 'SELL',
    //       stopPrice: '94500.00000000',
    //       workingTime: -1,
    //       selfTradePreventionMode: 'EXPIRE_MAKER'
    //     }
    //   ]
    // }

    //id
    let id = get(res, 'orderListId', '')

    //time
    //此時單已成立, 呼叫端傳入之時間函數失敗不得讓結果遺失
    let time = ''
    try {
        time = formatBinaTime(ott, get(res, 'transactionTime'))
    }
    catch (err) {
        time = ''
    }

    //symbol
    let symbol = get(res, 'symbol', '')

    //r
    let r = {

        id,
        time,
        symbol,

        quantity,

        timeStart: time,
        priceStart: price,
        uTrade,

        rTakeProfit,
        priceTakeProfit,
        rStopLoss,
        priceStopLoss,

        res,

    }

    return r
}


export default opBinaSpotLimit
