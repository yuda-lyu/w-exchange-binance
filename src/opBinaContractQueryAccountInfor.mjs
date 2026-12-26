import getOptReader from 'wsemi/src/getOptReader.mjs'
import callBinaRead from './callBinaRead.mjs'
import { shapeObj } from './classifyBinaErr.mjs'
import getBinaClient from './getBinaClient.mjs'


/**
 * 查帳戶資訊, 讀取失敗拋BinaOpError(err.execState、err.binance.attempts)
 *
 * @param {Object} st 設定物件
 * @param {Object} [opt={}] 須為一般物件(只讀自有屬性; 陣列、字串、函數、類別實例等即拋), forceTest(給了而非布林即拋), onTrace
 * @returns {Promise} resolve帳戶資訊
 */
let opBinaContractQueryAccountInfor = async(st, opt = {}) => {

    //opt
    let rd = getOptReader('w-exchange-binance', opt)

    //client
    let { client, recvWindow } = getBinaClient(st, rd, { useSymbol: false })

    //acInfo
    let acInfo = await callBinaRead(() => client.restAPI.accountInformationV3({ recvWindow }), { name: 'account', shape: shapeObj, onTrace: rd.read('onTrace') })
    // console.log('acInfo', acInfo)
    // acInfo {
    //   totalInitialMargin: '0.00000000',
    //   totalMaintMargin: '0.00000000',
    //   totalWalletBalance: '1003.27085983',
    //   totalUnrealizedProfit: '0.00000000',
    //   totalMarginBalance: '1003.27085983',
    //   totalPositionInitialMargin: '0.00000000',
    //   totalOpenOrderInitialMargin: '0.00000000',
    //   totalCrossWalletBalance: '1003.27085983',
    //   totalCrossUnPnl: '0.00000000',
    //   availableBalance: '1003.27085983',
    //   maxWithdrawAmount: '1003.27085983',
    //   assets:[...],
    //   positions: [...],
    // }

    let r = acInfo

    return r
}


export default opBinaContractQueryAccountInfor
