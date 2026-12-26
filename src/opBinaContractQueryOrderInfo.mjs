import cstr from 'wsemi/src/cstr.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import getBinaClient from './getBinaClient.mjs'
import getStrictReader from './getStrictReader.mjs'
import isExchangeId, { DESC_EXCHANGE_ID } from './isExchangeId.mjs'
import { readBinaAlgo, readBinaOrder } from './readBinaLeg.mjs'


//ID一律視為字串, 不經數值轉換以免進位成他單; 未給(undefined、null)回null, 給了而無效即拋
let getIdStr = (rdO, key) => {
    let v = rdO.strict(key, null, isExchangeId, DESC_EXCHANGE_ID)
    return v === null ? null : String(v)
}


/**
 * 查進場與止損止盈三腳之實際狀態, 整體不拋錯(設定無效仍拋), 各腳以結果物件承載錯誤
 *
 * 每腳為{ found:true, ...單 }或{ found:false, errKind:'NOT_OBSERVED'|'UNKNOWN', code, msg }; 未給該腳之ID且無tdid時為null
 * NOT_OBSERVED只代表本次未見(剛下單與剛觸發有落後), 不得作未執行之定論; UNKNOWN為查詢失敗
 *
 * 觀察回調事件見callBinaRead
 *
 * @param {Object} st 設定物件
 * @param {Object} o 含idEntry、idTp、idSl(交易所ID: 數字字串、BigInt或安全整數)或tdid(以tdid_ENTRY、_SL、_TP查), 可只給tdid; 各鍵給了而無效即拋(即使另有有效者)
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), onTrace
 * @returns {Promise} resolve { tdid, idEntry, idTp, idSl, resEntry, resTp, resSl }
 */
let opBinaContractQueryOrderInfo = async(st, o, opt = {}) => {

    //check
    if (!iseobj(o)) {
        throw new Error(`invalid o: must be an object with tdid or order ids`)
    }
    //  各識別碼未給(undefined、null)為null, 給了而無效即拋(即使另有有效者)
    let rdO = getStrictReader(o, 'o', ['tdid', 'idEntry', 'idTp', 'idSl'])
    let tdid = rdO.strict('tdid', null, isestr, 'a non-empty string')
    let idEntry = getIdStr(rdO, 'idEntry')
    let idTp = getIdStr(rdO, 'idTp')
    let idSl = getIdStr(rdO, 'idSl')
    if (tdid === null && idEntry === null && idTp === null && idSl === null) {
        throw new Error(`invalid o: must have tdid or at least one of idEntry, idTp, idSl`)
    }

    //opt
    let rd = getOptReader('w-exchange-binance', opt)

    //client
    let { client, SYMBOL, recvWindow } = getBinaClient(st, rd)
    let onTrace = rd.read('onTrace')

    //queryRegular: 查普通單(entry使用)
    let queryRegular = async() => {
        if (idEntry !== null) {
            return readBinaOrder({ client, symbol: SYMBOL, recvWindow, req: { orderId: idEntry }, onTrace })
        }
        if (tdid !== null) {
            return readBinaOrder({ client, symbol: SYMBOL, recvWindow, req: { origClientOrderId: `${tdid}_ENTRY` }, onTrace })
        }
        return null
    }

    //queryAlgo: 查algo單(TP/SL使用), openAlgoOrders→queryAlgoOrder→未見
    let queryAlgo = async(algoId, suffix) => {
        if (algoId !== null) {
            return readBinaAlgo({ client, symbol: SYMBOL, recvWindow, req: { algoId }, onTrace })
        }
        if (tdid !== null) {
            return readBinaAlgo({ client, symbol: SYMBOL, recvWindow, req: { clientAlgoId: `${tdid}_${suffix}` }, onTrace })
        }
        return null
    }

    //依序查3筆(序列避免撞rate limit)
    let resEntry = await queryRegular()
    let resTp = await queryAlgo(idTp, 'TP')
    let resSl = await queryAlgo(idSl, 'SL')

    //r
    let r = {
        tdid,
        idEntry: idEntry !== null ? idEntry : (resEntry && resEntry.found ? cstr(resEntry.orderId) : null),
        idTp: idTp !== null ? idTp : (resTp && resTp.found ? cstr(resTp.algoId) : null),
        idSl: idSl !== null ? idSl : (resSl && resSl.found ? cstr(resSl.algoId) : null),
        resEntry,
        resTp,
        resSl,
    }
    // r {
    //   tdid: 'tdid-20260729213334-cB7pjm',
    //   idEntry: '14925106909',
    //   idTp: '1000000149617643',
    //   idSl: '1000000149617632',
    //   resEntry: {
    //     found: true,
    //     orderId: 14925106909,
    //     symbol: 'ETHUSDT',
    //     status: 'FILLED',          //'NEW' / 'FILLED' / 'CANCELED' / 'EXPIRED' ...
    //     clientOrderId: 'tdid-20260729213334-cB7pjm_ENTRY',
    //     avgPrice: '1908.17000',    //實際成交均價
    //     executedQty: '0.011',      //實際成交數量
    //     cumQuote: '20.98987',      //名義成交金額(USDT)
    //     ...
    //   },
    //   resTp: {
    //     found: true,
    //     algoId: 1000000149617643,
    //     symbol: 'ETHUSDT',
    //     algoStatus: 'NEW',         //'NEW' / 'CANCELED' / 'TRIGGERING' / 'FINISHED' ...
    //     clientAlgoId: 'tdid-20260729213334-cB7pjm_TP',
    //     triggerPrice: '2060.54',
    //     actualQty: '0.0',          //觸發後才有值
    //     actualOrderId: '',         //觸發後產生的普通單orderId(未觸發為空)
    //     ...
    //   },
    //   resSl: { found: false, errKind: 'NOT_OBSERVED', code: -2013, msg: 'Order does not exist.' }
    // }

    return r
}


export default opBinaContractQueryOrderInfo
