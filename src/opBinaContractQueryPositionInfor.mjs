import getOptReader from 'wsemi/src/getOptReader.mjs'
import callBinaRead from './callBinaRead.mjs'
import { shapePositions } from './classifyBinaErr.mjs'
import getBinaClient from './getBinaClient.mjs'


/**
 * 查 settings.symbol 的持倉詳細資料 (走 /fapi/v3/positionRisk = positionInformationV3).
 * 回傳陣列: hedge mode 每個 positionSide (LONG/SHORT) 一筆; one-way mode 只一筆 (BOTH); 無部位時不回該列.
 * 欄位含 entryPrice/breakEvenPrice/markPrice/unRealizedProfit/liquidationPrice/notional/positionAmt/positionSide 等.
 * 比 accountInformationV3.positions 更詳細(多 entryPrice/markPrice/liquidationPrice 等).
 * 讀取失敗拋BinaOpError(err.execState、err.binance.attempts)
 *
 * @param {Object} st 設定物件
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), onTrace
 * @returns {Promise} resolve持倉陣列
 */
let opBinaContractQueryPositionInfor = async(st, opt = {}) => {

    //opt
    let rd = getOptReader('w-exchange-binance', opt)

    //client
    let { client, SYMBOL, recvWindow } = getBinaClient(st, rd)

    //持倉
    return callBinaRead(() => client.restAPI.positionInformationV3({ symbol: SYMBOL, recvWindow }), { name: 'positionRisk', shape: shapePositions, onTrace: rd.read('onTrace') })
}


export default opBinaContractQueryPositionInfor
