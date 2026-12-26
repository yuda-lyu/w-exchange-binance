import getOptReader from 'wsemi/src/getOptReader.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import getBinaClient from './getBinaClient.mjs'
import getStrictReader from './getStrictReader.mjs'
import { readBinaAlgo, readBinaOrder } from './readBinaLeg.mjs'


/**
 * 以自訂ID查單, 供下單狀態未知時回查. 查詢結果以結果物件承載, 不因查無或網路失敗而拋錯(設定無效仍拋)
 *
 * errKind: 'NOT_OBSERVED'只代表本次未見(剛下單與剛觸發有落後), 不得作未執行之定論; 'UNKNOWN'為查詢失敗
 *
 * 觀察回調事件見callBinaRead
 *
 * @param {Object} st 設定物件
 * @param {Object} ids { clientOrderId }普通單或{ clientAlgoId }algo單, 擇一(各鍵給了而非非空字串即拋, 即使另一個有效)
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), symbol(未給取st.symbol, 給了而非非空字串即拋), onTrace
 * @returns {Promise} resolve { found, order, errKind, code, msg }
 */
let opBinaContractQueryOrderByClientId = async(st, ids, opt = {}) => {

    //check
    if (!iseobj(ids)) {
        throw new Error(`invalid ids: must be an object with clientOrderId or clientAlgoId`)
    }
    //  各ID未給(undefined、null)為null, 給了而無效即拋(即使另一個有效)
    let rdIds = getStrictReader(ids, 'ids', ['clientOrderId', 'clientAlgoId'])
    let clientOrderId = rdIds.strict('clientOrderId', null, isestr, 'a non-empty string')
    let clientAlgoId = rdIds.strict('clientAlgoId', null, isestr, 'a non-empty string')
    if ((clientOrderId === null) === (clientAlgoId === null)) {
        throw new Error(`invalid ids: must have exactly one of clientOrderId, clientAlgoId as a non-empty string`)
    }

    //client
    //  opt.symbol決定查哪個標的, 未給(undefined、null)取st.symbol, 給了而無效即拋(R-STRICTOPT), 不改查st.symbol
    let rd = getOptReader('w-exchange-binance', opt)
    let symbolOpt = rd.strict('symbol', null, isestr, 'a non-empty string')
    let { client, SYMBOL, recvWindow } = getBinaClient(st, rd, { useSymbol: symbolOpt === null })
    let symbol = symbolOpt === null ? SYMBOL : symbolOpt
    let onTrace = rd.read('onTrace')

    //查
    let r = clientOrderId !== null
        ? await readBinaOrder({ client, symbol, recvWindow, req: { origClientOrderId: clientOrderId }, onTrace })
        : await readBinaAlgo({ client, symbol, recvWindow, req: { clientAlgoId }, onTrace })
    if (r.found) {
        let { found, ...order } = r
        return { found, order, errKind: null, code: null, msg: '' }
    }
    return { found: false, order: null, errKind: r.errKind, code: r.code, msg: r.msg }
}


export default opBinaContractQueryOrderByClientId
