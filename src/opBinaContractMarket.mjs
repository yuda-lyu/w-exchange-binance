import get from 'lodash-es/get.js'
import cdbl from 'wsemi/src/cdbl.mjs'
import cstr from 'wsemi/src/cstr.mjs'
import delay from 'wsemi/src/delay.mjs'
import dig from 'wsemi/src/dig.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isenum from 'wsemi/src/isenum.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import binaInFlight from './binaInFlight.mjs'
import calcContractQuantity, { calcContractQuantityStep, checkUTradeNotional } from './calcContractQuantity.mjs'
import { calcFloorQtyStep, calcProtectPrice, calcProtectPriceStep, decIsZero, isBelowMinNotional, readOptDigits, readOptNum, readSymbolRule } from './checkOrderParams.mjs'
import { checkContractBounds, checkContractMaxNotional, checkContractMaxUnits, checkContractRuleBuffer, checkContractUnits, getContractRule, loadBuildBaseUnitNotional, loadCalcBaseUnitQuantity } from './calcContractUnitsQuantity.mjs'
import callBinaRead from './callBinaRead.mjs'
import { BinaOpError, classifyBinaErr, sendBina, shapeCode200, shapeEntry, shapeLeverage, shapeMark, shapePositions, toBinanceInfo } from './classifyBinaErr.mjs'
import formatBinaTime from './formatBinaTime.mjs'
import getBinaClient from './getBinaClient.mjs'
import placeBinaProtect, { GAP_MS, getProtectOutcome } from './placeBinaProtect.mjs'
import { readBinaAlgo, readBinaOrder } from './readBinaLeg.mjs'
import reconcileBinaOrder, { getPosAmt } from './reconcileBinaOrder.mjs'


//tdid不含底線: 殘單與歷史依字尾解析; 加_ENTRY不超過幣安之36字元上限
let REG_TDID = /^[.A-Z:/a-z0-9-]{1,30}$/


/**
 * 合約市價進場並掛止損止盈, 全程皆成才回傳, 其餘一律拋BinaOpError
 *
 * err.outcome:
 * - TDID_IN_FLIGHT, TDID_USED: 本次未送單(err.state.sentThisCall為false); 前次可能已成交, 見err.state(TDID_IN_FLIGHT之前次狀態在err.state.previous), 不得換新ID重下
 * - NOT_ENTERED: err.state.stage為precheck、setup、mark、deadline、entry, 本次未增加部位(不代表帳戶無部位)
 * - ENTRY_UNKNOWN: 進場狀態未知, 未掛保護, 不得重送; 同程序內該tdid不釋放(再呼叫得TDID_IN_FLIGHT), 重啟後未過err.state.entry.conclusiveAfter不得重呼叫
 * - ENTERED_PARTIAL_UNKNOWN: 已知部分成交而終局未明, 已嘗試以已知量掛保護, 兩腳結果須判err.state.sl、err.state.tp與err.state.protectOutcome(null為兩腳皆掛上)
 * - ENTERED_SL_ONLY, ENTERED_TP_ONLY, ENTERED_UNPROTECTED, ENTERED_PROTECTION_UNKNOWN, ENTERED_POSITION_CHANGED: 進場已成交, 保護單未全部確認, 本函數不自動平倉, 須由呼叫端接手(可用opBinaContractPlaceProtection補掛); reason:conflict表同ID舊單量價不符而未掛
 *
 * err.execState: NOT_ENTERED為'notExecuted'(指本次), TDID類與ENTRY_UNKNOWN為'unknown', ENTERED類為'executed'
 *
 * 呼叫端義務: 呼叫前把tdid與意圖落盤; tdid須全域唯一, 查得0成交終局者再呼叫得TDID_USED, 須換新; 不得以Promise.race包裝本操作後另起新tdid(外層放棄不會中止已送之單)
 *
 * 成功回傳之quantity為實際成交量, uTradeReal以成交量計, priceStart仍為標記價
 *
 * 觀察回調事件見callBinaRead、reconcileBinaOrder、placeBinaProtect
 *
 * 本函數依下單金額定量; 依單位數定量(數量 = 單位數 × 交易規則下之最小合法數量)見opBinaContractMarketUnits
 *
 * 取位為0即拒: 數量(依金額或依單位數)截位後為0 ⇒ NOT_ENTERED(err.state.entry.reason為quantityInvalid); 止盈價或止損價取位後為0 ⇒ NOT_ENTERED(reason為protectPriceInvalid); 皆於進場單之前(標記價等讀取可先於它), 本次不送任何下單請求
 *
 * @param {Object} st 設定物件, digPrice、digContractQuantity須為0~100之有效整數(給了opt.symbolRule時可不給, 給了仍須有效); uTrade(下單金額下限)、notional(最小名義價值)、quantityLow(最小數量)未給(undefined、null、'')不檢, 給了須為有效數字; 無效皆於送任何請求之前拋
 * @param {Function} ott 時間函數
 * @param {String} mode 'long'或'short'
 * @param {String} tdid 交易識別字, ^[.A-Z:/a-z0-9-]{1,30}$
 * @param {Number|String} uTrade 下單金額(有效數字), 取至2位小數後不小於0.01, 且不小於st.uTrade、st.notional(有設定者)、opt.symbolRule.minNotional(有設定者)
 * @param {Number|String} rTakeProfit 止盈比例, 大於0小於0.25; 止盈價 = (1 ± rTakeProfit) × 標記價(多為+、空為-), 十進位四捨五入至digPrice位(給了opt.symbolRule者至tickSize之整數倍)
 * @param {Number|String} rStopLoss 止損比例, 大於0小於0.15; 止損價 = (1 ∓ rStopLoss) × 標記價, 同上
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(true為測試端點、false為正式端點; 未給取st.forTestAll、再取st.binance.forTest, 皆未給為測試), setLever、setCrossMargin、setDualSide(true為進場前先送該項帳戶設定, 未給為不送), entryDeadlineMs(進場前已超過此毫秒即不送單, 大於0且不超過2147483647, 未給為不限時); 以上各鍵(含st之兩旗標)給了(非undefined、null)而無效(旗標與帳戶設定非布林)即於送任何請求之前拋; onTrace, symbolRule(選填, 交易規則{tickSize,stepSize,minNotional}, 與交易所filters同語意: 數量依stepSize之整數倍向下截位、止盈止損價依tickSize之整數倍四捨五入, 全程十進位; minNotional給了時數量 × 標記價不足 ⇒ NOT_ENTERED(reason為notionalInsufficient); 無效即於送任何請求之前以固定訊息拋, 見README)
 * @returns {Promise} resolve成功結果, reject BinaOpError
 */
let opBinaContractMarket = async(st, ott, mode, tdid, uTrade, rTakeProfit, rStopLoss, opt = {}) => {
    return runContractMarket(false, st, ott, mode, tdid, uTrade, rTakeProfit, rStopLoss, opt)
}


//合約市價進場之本體, 供opBinaContractMarket(依金額定量, byUnits為false, amount為uTrade)與opBinaContractMarketUnits(依單位數定量, byUnits為true, amount為units)共用
//內部用: 不列入聚合入口、不入文件, 介面不保證相容
let runContractMarket = async(byUnits, st, ott, mode, tdid, amount, rTakeProfit, rStopLoss, opt = {}) => {

    let tStart = performance.now()
    let name = byUnits ? 'opBinaContractMarketUnits' : 'opBinaContractMarket'

    //check ott
    if (!isfun(ott)) {
        throw new Error(`invalid ott: must be a function`)
    }

    //check mode
    if (mode !== 'long' && mode !== 'short') {
        throw new Error(`invalid mode: must be 'long' or 'short'`)
    }

    //check tdid
    if (typeof tdid !== 'string' || !REG_TDID.test(tdid)) {
        throw new Error(`invalid tdid: must be a string of 1 to 30 characters from A-Z a-z 0-9 . : / -`)
    }

    //symbolRule, 選填之交易規則(R-ORDERPARAM-08), 給了而無效即於送任何請求之前以固定訊息拋; 給了時數量與止盈止損價依stepSize、tickSize之整數倍, st.digXxx不再決定送出之精度
    let rd = getOptReader('w-exchange-binance', opt)
    let symbolRule = readSymbolRule(rd.strict('symbolRule', null, () => true, 'an object'))
    let bRule = symbolRule !== null

    //check uTrade(依金額定量)或units(依單位數定量, 不使用uTrade與st.uTrade)
    //依金額定量之參數(R-ORDERPARAM): st.uTrade(下單金額下限)、st.notional(最小名義價值)、st.quantityLow(最小數量)未給(undefined、null、'')不檢, 給了須為有效數字, 無效即拋;
    //  uTrade取至2位小數後須不小於0.01, 否則定量必為0而失敗於取標記價之後(已改槓桿、保證金模式、持倉模式), 故於任何API呼叫前先拒
    let uTrade = null
    let units = null
    let notional = null //最小名義價值(交易所MIN_NOTIONAL), 未設定則不檢不補量
    let quantityLow = null //最小數量, 未設定則不檢
    if (byUnits) {
        units = checkContractUnits(amount, 'units')
    }
    else {
        uTrade = amount
        if (!isenum(uTrade)) {
            throw new Error(`invalid uTrade: must be a valid number`)
        }
        let uTradeDef = readOptNum(get(st, 'uTrade'), 'st.uTrade')
        uTrade = Number(uTrade)
        if (uTradeDef !== null && uTrade < uTradeDef) {
            throw new Error(`invalid uTrade: must not be less than st.uTrade`)
        }
        uTrade = dig(uTrade, 2)
        if (!(Number(uTrade) >= 0.01)) {
            throw new Error(`invalid uTrade: must be a number not less than 0.01 after rounding to 2 decimals`)
        }
        notional = readOptNum(get(st, 'notional'), 'st.notional')
        quantityLow = readOptNum(get(st, 'quantityLow'), 'st.quantityLow')

        //check notional, uTrade須不低於最小名義價值, 於任何API呼叫前先檢
        checkUTradeNotional(uTrade, notional)

        //check symbolRule.minNotional, 下單金額低於者數量 × 標記價必不足, 於任何API呼叫前先檢(取得標記價後另判數量 × 標記價)
        if (bRule && isBelowMinNotional(symbolRule.minNotional, uTrade, 1)) {
            throw new Error(`invalid uTrade: must not be less than opt.symbolRule.minNotional`)
        }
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

    //check settings, 位數須為0~100之有效整數(R-ORDERPARAM), 其後只用轉換值; 給了symbolRule時可不給(給了仍須有效)
    let digPrice = readOptDigits(get(st, 'digPrice'), 'st.digPrice', !bRule)
    let digContractQuantity = null
    if (!byUnits) {
        digContractQuantity = readOptDigits(get(st, 'digContractQuantity'), 'st.digContractQuantity', !bRule)
    }

    //依單位數定量: 每單名目之上限(opt.maxNotional, 必給)、單位數之上限(opt.maxUnits)、交易規則(opt.rule, 未給則由st轉成)、緩衝(opt.buffer)與回測套件之兩函數, 皆於任何API呼叫前檢測與載入;
    //  各鍵給了而無效即拋(影響下單數量, 不視為未給); 規則與緩衝之有效性與可計算性交buildBaseUnitNotional判定(checkContractRuleBuffer), 上限之下界(checkContractBounds)亦於此先核; unit = 本次之定量資訊(記於state.unit與回傳)
    let unit = null
    let calcBaseUnitQuantity = null
    if (byUnits) {
        let maxNotional = checkContractMaxNotional(rd.strict('maxNotional', null, () => true, 'a positive number'), 'opt.maxNotional')
        let maxUnits = checkContractMaxUnits(rd.strict('maxUnits', null, () => true, 'a positive integer'), 'opt.maxUnits')
        if (maxUnits !== null && units > maxUnits) {
            throw new Error(`invalid units: must not exceed opt.maxUnits`)
        }
        let ruleOpt = rd.strict('rule', null, () => true, 'an object')
        let ruleIn = ruleOpt === null ? getContractRule(st) : ruleOpt
        calcBaseUnitQuantity = await loadCalcBaseUnitQuantity()
        let buildBaseUnitNotional = await loadBuildBaseUnitNotional()
        let rb = checkContractRuleBuffer(buildBaseUnitNotional, ruleIn, rd.strict('buffer', null, () => true, 'a number from 0 to 1'), units, 'opt')
        checkContractBounds(calcBaseUnitQuantity, rb.rule, rb.buffer, units, maxNotional)
        unit = { units, rule: rb.rule, buffer: rb.buffer, maxNotional, maxUnits, k: null, q0: null, n0: null, quantityStr: null, notional: null }
    }

    //帳戶設定(槓桿、保證金模式、持倉模式)與進場時限, 未給(undefined、null)為不設定與不限時, 給了而無效即拋(R-STRICTOPT); 其後只用轉換值
    let setLever = rd.strict('setLever', false, isbol, 'a boolean')
    let setCrossMargin = rd.strict('setCrossMargin', false, isbol, 'a boolean')
    let setDualSide = rd.strict('setDualSide', false, isbol, 'a boolean')
    let entryDeadlineMs = rd.strictNum('entryDeadlineMs', null, { use: 'timer', gt: 0 }, 'a number greater than 0 and at most 2147483647')

    //onTrace, 觀察回調非函數視為未給
    let onTrace = rd.read('onTrace')

    //client
    let { client, SYMBOL, basePath, recvWindow } = getBinaClient(st, rd)

    //依單位數定量: 規則帶標的時須為本單之標的(未帶者照收)
    if (byUnits && unit.rule.symbol !== undefined && unit.rule.symbol !== SYMBOL) {
        throw new Error(`invalid opt.rule.symbol: must equal st.symbol`)
    }

    //idir, sideIn, sideOut, pos
    let idir = mode === 'short' ? -1 : 1
    let sideIn = mode === 'short' ? 'SELL' : 'BUY'
    let sideOut = mode === 'short' ? 'BUY' : 'SELL'
    let pos = mode === 'short' ? 'SHORT' : 'LONG'

    //cid
    let cidEntry = `${tdid}_ENTRY`
    let cidSl = `${tdid}_SL`
    let cidTp = `${tdid}_TP`

    //state, 拋錯時帶給呼叫端
    let state = {
        tdid,
        stage: null,
        setup: {},
        entry: { status: 'notSent', orderId: null, clientOrderId: cidEntry, executedQty: null, maxExecutedQty: null, tSign: null, conclusiveAfter: null, confirmedBy: null, reason: null, res: null },
        sl: { status: 'notSent', algoId: null, clientAlgoId: cidSl, reason: null, tSign: null, conclusiveAfter: null, res: null },
        tp: { status: 'notSent', algoId: null, clientAlgoId: cidTp, reason: null, tSign: null, conclusiveAfter: null, res: null },
    }
    if (byUnits) {
        state.unit = unit
    }

    let fail = (outcome, execState, err = null) => {
        let info = err ? classifyBinaErr(err) : null
        return new BinaOpError(`${name} failed: ${outcome}`, {
            outcome,
            execState,
            state,
            binance: err && err.binance ? err.binance : (info ? toBinanceInfo(info) : null),
            cause: err || undefined,
        })
    }

    let notEntered = (stage, err = null) => {
        state.stage = stage
        return fail('NOT_ENTERED', 'notExecuted', err)
    }

    //同程序在途防護, 與MarketEntry共用, 鍵為實際之進場ID
    let keyInFlight = `${basePath}|${cidEntry}`
    if (binaInFlight.has(keyInFlight)) {
        state.sentThisCall = false
        state.previous = binaInFlight.get(keyInFlight)
        throw fail('TDID_IN_FLIGHT', 'unknown')
    }
    binaInFlight.set(keyInFlight, state)

    let keepInFlight = false
    try {

        //TDID閘: 同ID已成交後重送會被接受而部位加倍, 故送單前先查. -2013只代表本次未觀察到, 跨程序靠呼叫端落盤
        let gate = await readBinaOrder({ client, symbol: SYMBOL, recvWindow, req: { origClientOrderId: cidEntry }, onTrace })
        if (gate.found) {
            let readLeg = async (legBase, clientAlgoId) => {
                let res = await readBinaAlgo({ client, symbol: SYMBOL, recvWindow, req: { clientAlgoId }, onTrace })
                let status = 'found'
                if (!res.found) {
                    status = res.errKind === 'NOT_OBSERVED' ? 'notObserved' : 'unknown'
                }
                return { ...legBase, status, algoId: res.found ? cstr(res.algoId) : null, res }
            }
            state.entry = { ...state.entry, status: 'found', orderId: cstr(gate.orderId), executedQty: gate.executedQty, res: gate }
            state.sl = await readLeg(state.sl, cidSl)
            state.tp = await readLeg(state.tp, cidTp)
            state.sentThisCall = false
            throw fail('TDID_USED', 'unknown')
        }
        if (gate.errKind !== 'NOT_OBSERVED') {
            state.entry.reason = 'precheckFailed'
            state.entry.precheck = { errKind: gate.errKind, code: gate.code, msg: gate.msg }
            throw notEntered('precheck')
        }

        //帳戶設定, 冪等, 重呼叫安全; -4046、-4059判無須變更, 不比對字串
        let runSetup = async (setupName, fn, shape) => {
            try {
                await sendBina(fn, shape)
                state.setup[setupName] = 'changed'
            }
            catch (err) {
                let info = classifyBinaErr(err)
                if (info.kind === 'noChange') {
                    state.setup[setupName] = 'unchanged'
                    return
                }
                state.setup[setupName] = info.execState === 'notExecuted' ? 'rejected' : 'unknown'
                throw notEntered('setup', err)
            }
        }

        //槓桿改為1x
        if (setLever) {
            await runSetup('lever', () => client.restAPI.changeInitialLeverage({ symbol: SYMBOL, leverage: 1, recvWindow }), shapeLeverage)
        }

        //使用全倉
        if (setCrossMargin) {
            await runSetup('crossMargin', () => client.restAPI.changeMarginType({ symbol: SYMBOL, marginType: 'CROSSED', recvWindow }), shapeCode200)
        }

        //同時存在多空倉位(Hedge mode)
        if (setDualSide) {
            await runSetup('dualSide', () => client.restAPI.changePositionMode({ dualSidePosition: true, recvWindow }), shapeCode200)
        }

        //標記價與部位快照, 閘過後才讀, 止損止盈價才新
        let price = null
        let posBefore = null
        try {
            let rs = await Promise.all([
                callBinaRead(() => client.restAPI.markPrice({ symbol: SYMBOL }), { name: 'markPrice', shape: shapeMark, onTrace }),
                callBinaRead(() => client.restAPI.positionInformationV3({ symbol: SYMBOL, recvWindow }), { name: 'positionRisk', shape: shapePositions, onTrace }),
            ])
            price = get(rs[0], 'markPrice', '')
            posBefore = getPosAmt(rs[1], pos)
        }
        catch (err) {
            throw notEntered('mark', err)
        }

        //quantity, 依金額: 向下取整至step, 名義(標記價*數量)不足notional時只補1個step, 不足quantityLow拋錯
        //依單位數: units×q0(標記價), 由calcBaseUnitQuantity求得(數量字串即其quantityStr), uTrade記為計畫名義(數量×標記價, 2位小數), 定量資訊記於unit
        //下單設定止盈止損價格(USDT): (1 ± 比例) × 標記價, 十進位四捨五入至digPrice位(給了symbolRule者至tickSize之整數倍, R-ORDERPARAM-07、08); 於數量求得後計算(標記價非正數者先由數量之檢測拒)
        //給了symbolRule: 數量取至stepSize之整數倍(依單位數定量者, 由opt.rule求得之數量再向下截至stepSize之整數倍, 截位為0即拒; state.unit仍記規則求得之值), 截位為0者同quantityInvalid
        let quantity = null
        let priceTakeProfit = null
        let priceStopLoss = null
        try {
            if (byUnits) {
                let bu = calcBaseUnitQuantity(price, unit.rule, { buffer: unit.buffer, units })
                Object.assign(unit, { k: bu.k, q0: bu.q0, n0: bu.n0, quantityStr: bu.quantityStr, notional: bu.notional })
                quantity = bu.quantityStr
                if (bRule) {
                    quantity = calcFloorQtyStep(bu.quantityStr, 1, symbolRule.step)
                    if (decIsZero(quantity)) {
                        throw new Error(`invalid quantity: must be greater than 0 after truncating to opt.symbolRule.stepSize`)
                    }
                }
                uTrade = dig(bu.notional, 2)
            }
            else {
                quantity = bRule ? calcContractQuantityStep(uTrade, price, symbolRule.step, { quantityLow, notional }) : calcContractQuantity(uTrade, price, digContractQuantity, { quantityLow, notional })
            }
            priceTakeProfit = bRule ? calcProtectPriceStep(rTakeProfit, idir, price, 1, symbolRule.tick) : calcProtectPrice(rTakeProfit, idir, price, 1, digPrice)
            priceStopLoss = bRule ? calcProtectPriceStep(rStopLoss, -idir, price, 1, symbolRule.tick) : calcProtectPrice(rStopLoss, -idir, price, 1, digPrice)
        }
        catch (err) {
            state.entry.reason = 'quantityInvalid'
            throw notEntered('mark', err)
        }

        //止盈價或止損價取位後為0(標記價極小或tickSize過大): 保護單之觸發價0必被交易所拒而部位無保護, 故於進場單之前拒(R-ORDERPARAM-08)
        if (decIsZero(priceTakeProfit) || decIsZero(priceStopLoss)) {
            state.entry.reason = 'protectPriceInvalid'
            throw notEntered('mark')
        }

        //minNotional, 數量 × 標記價不足即拒(恰等於不拒; 交易所對MARKET單以標記價計算, 見calcContractQuantity)
        if (bRule && isBelowMinNotional(symbolRule.minNotional, quantity, price)) {
            state.entry.reason = 'notionalInsufficient'
            throw notEntered('mark')
        }

        //依單位數定量之上限: 計畫名義超過opt.maxNotional、數量超過規則之maxQty ⇒ 不送單(計算值見state.unit)
        if (byUnits && unit.notional > unit.maxNotional) {
            state.entry.reason = 'notionalExceeded'
            throw notEntered('mark')
        }
        if (byUnits && unit.rule.maxQty !== undefined && Number(quantity) > unit.rule.maxQty) {
            state.entry.reason = 'quantityExceeded'
            throw notEntered('mark')
        }

        //外層時限已過即不送單
        if (entryDeadlineMs !== null && performance.now() - tStart > entryDeadlineMs) {
            throw notEntered('deadline')
        }

        //進場, RESULT: 回應逐欄核驗, 非FILLED走回查. 進場單一律不重送(同ID依序重送會重複成交)
        let tSign = performance.now()
        let tSignWall = Date.now()
        state.entry.tSign = tSignWall
        let resEntry = null
        let source = null
        let seed = null
        let errEntry = null
        let notes = []
        try {
            resEntry = await sendBina(() => client.restAPI.newOrder({
                symbol: SYMBOL,
                side: sideIn,
                positionSide: pos,
                type: 'MARKET',
                quantity,
                newClientOrderId: cidEntry,
                newOrderRespType: 'RESULT',
                recvWindow,
            }), shapeEntry(cidEntry))
            if (resEntry.status !== 'FILLED' || cdbl(resEntry.executedQty) <= 0) {
                source = 'server'
                seed = resEntry
            }
        }
        catch (err) {
            let info = classifyBinaErr(err)
            errEntry = err
            if (info.kind === 'duplicate') {
                state.entry.status = 'found'
                state.sentThisCall = false
                throw fail('TDID_USED', 'unknown', err)
            }
            if (info.execState === 'notExecuted') {
                state.entry.status = 'rejected'
                state.entry.reason = 'rejected'
                state.entry.confirmedBy = 'rejectedByExchange'
                throw notEntered('entry', err)
            }
            source = info.source
        }

        //回查
        let executedQty = get(resEntry, 'executedQty', '0')
        let bPartial = false
        if (source !== null) {
            let rec = await reconcileBinaOrder({
                client,
                symbol: SYMBOL,
                cid: cidEntry,
                side: sideIn,
                positionSide: pos,
                origQty: quantity,
                posBefore,
                tSign,
                tSignWall,
                source,
                seed,
                recvWindow,
                onTrace,
            })
            state.entry.tSign = rec.tSign
            state.entry.conclusiveAfter = rec.conclusiveAfter
            state.entry.confirmedBy = rec.confirmedBy
            state.entry.reason = rec.reason
            state.entry.maxExecutedQty = rec.maxExecutedQty
            state.entry.res = rec.order
            if (rec.conclusion === 'terminalZero' || rec.conclusion === 'notExecuted') {
                state.entry.status = 'notExecuted'
                state.entry.executedQty = '0'
                throw notEntered('entry')
            }
            if (rec.conclusion === 'unknown') {
                state.entry.status = 'unknown'
                keepInFlight = true
                throw fail('ENTRY_UNKNOWN', 'unknown', errEntry)
            }
            if (rec.conclusion === 'partial') {
                bPartial = true
                keepInFlight = true
                executedQty = rec.maxExecutedQty
            }
            else {
                executedQty = rec.executedQty
            }
            resEntry = rec.order
            notes.push('entry:reconciled')
        }

        state.entry.status = bPartial ? 'partial' : 'filled'
        state.entry.orderId = cstr(get(resEntry, 'orderId', ''))
        state.entry.executedQty = executedQty
        state.entry.maxExecutedQty = executedQty
        state.entry.res = resEntry

        //止損止盈, 數量一律實際成交量
        let protectBase = {
            client,
            symbol: SYMBOL,
            side: sideOut,
            positionSide: pos,
            quantity: executedQty,
            minPos: Math.abs(posBefore) + cdbl(executedQty), //重送前排除已觸發之基準: 進場後部位至少應有之量
            recvWindow,
            onTrace,
        }

        //幣安帶單有下單速率限制20筆/10s, 每單至少500ms
        await delay(GAP_MS)

        //止損
        //2025-12-09起Binance將條件單(STOP_MARKET/TAKE_PROFIT_MARKET等)強制走algoOrder, 否則回-4120
        state.sl = await placeBinaProtect({ ...protectBase, cid: cidSl, type: 'STOP_MARKET', triggerPrice: priceStopLoss })

        //止損triggered即不掛止盈: 部位已動, 孤單會反向
        if (state.sl.status !== 'triggered') {

            //幣安帶單有下單速率限制20筆/10s, 每單至少500ms
            await delay(GAP_MS)

            //止盈
            state.tp = await placeBinaProtect({ ...protectBase, cid: cidTp, type: 'TAKE_PROFIT_MARKET', triggerPrice: priceTakeProfit })

            //幣安帶單有下單速率限制20筆/10s, 每單至少500ms
            await delay(GAP_MS)

        }

        let outcome = getProtectOutcome(state.sl, state.tp)
        state.protectOutcome = outcome
        if (bPartial) {
            throw fail('ENTERED_PARTIAL_UNKNOWN', 'executed')
        }
        if (outcome !== null) {
            throw fail(outcome, 'executed')
        }

        //SDK將大於Number.MAX_SAFE_INTEGER的整數parse為bigint, 故ID統一cstr()持有
        let idEntry = cstr(get(resEntry, 'orderId', ''))
        let idTp = state.tp.algoId
        let idSl = state.sl.algoId
        let resTp = state.tp.res
        let resSl = state.sl.res

        //uCost
        let uCost = dig(cdbl(price) * cdbl(executedQty), 2)

        //time, 此時部位與兩腳皆已成立, 呼叫端傳入之時間函數失敗不得讓結果遺失
        let time = ''
        try {
            time = formatBinaTime(ott, get(resEntry, 'updateTime'))
        }
        catch (err) {
            notes.push('timeStart:formatFailed')
        }

        return {

            mode,

            symbol: SYMBOL,

            quantity: executedQty,

            timeStart: time,
            priceStart: price,
            uTrade,
            uTradeReal: uCost,

            rTakeProfit,
            priceTakeProfit,

            rStopLoss,
            priceStopLoss,

            idTrade: tdid,
            idEntry,
            idTp, //實際是algoId(已String化), 保留欄位名供下游零改動
            idSl, //實際是algoId(已String化), 保留欄位名供下游零改動

            clientOrderIdEntry: cidEntry,
            clientOrderIdTp: cidTp, //實際是clientAlgoId, 保留欄位名供下游零改動
            clientOrderIdSl: cidSl, //實際是clientAlgoId, 保留欄位名供下游零改動

            //algo專用語意欄位, 取消時依此判斷走普通還是algo路徑
            isAlgoTp: true,
            isAlgoSl: true,
            algoIdTp: idTp,
            algoIdSl: idSl,
            clientAlgoIdTp: cidTp,
            clientAlgoIdSl: cidSl,

            resEntry,
            resTp,
            resSl,

            notes,

            //依單位數定量時另帶單位數與本次之定量資訊
            ...(byUnits ? { units, unit } : {}),

        }

    }
    finally {
        if (!keepInFlight) {
            binaInFlight.delete(keyInFlight)
        }
    }

}


export { REG_TDID, runContractMarket }
export default opBinaContractMarket
