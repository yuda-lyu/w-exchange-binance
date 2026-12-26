import getOptReader from 'wsemi/src/getOptReader.mjs'
import { cancelBinaAll } from './cancelBinaSingle.mjs'
import getBinaClient from './getBinaClient.mjs'


/**
 * 撤該SYMBOL所有「普通單」(走 /fapi/v1/order 路徑、NEW狀態的非algo單).
 * 典型用途: 測試帳號重置、緊急全撤. 注意:不會撤algo單(TP/SL條件單),請另呼叫 opBinaContractCancelAllAlgoOrder.
 *
 * 狀態未知時查開啟清單: 空即成功並帶inFlightUntil(原請求可能仍在途, 該時刻前新掛之單可能被撤); 不空不自動重送, 拋BinaOpError(err.execState='unknown', err.state.remaining)
 *
 * 觀察回調事件: cancelSend{id,n}, cancelDone{id,state}
 *
 * @param {Object} st 設定物件
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), onTrace
 * @returns {Promise} resolve { state:'CANCELED_ALL', remaining:0, inFlightUntil, res }, reject BinaOpError
 */
let opBinaContractCancelAllOrder = async(st, opt = {}) => {

    //opt
    let rd = getOptReader('w-exchange-binance', opt)

    //client
    let { client, SYMBOL, recvWindow } = getBinaClient(st, rd)

    //撤所有普通單
    return cancelBinaAll({ client, symbol: SYMBOL, isAlgo: false, recvWindow, onTrace: rd.read('onTrace') })
}


export default opBinaContractCancelAllOrder
