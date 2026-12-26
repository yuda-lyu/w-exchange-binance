//交易所單號(普通單之orderId、algo單之algoId)之判定(R-EXCHANGEID): 大於0之整數, 以數字字串、BigInt或安全整數給; 檢測通過者一律以String()轉為字串後送出, 不經數值轉換以免成為他單
//  SDK把回應內大於Number.MAX_SAFE_INTEGER之整數解析為BigInt, 故列單所得之單號可為數字或BigInt
//  大於安全整數之數字已失真(可能為不存在之單或別的單), 無效
//內部用: 不列入聚合入口、不入文件, 介面不保證相容
let isExchangeId = (v) => {
    if (typeof v === 'bigint') {
        return v > 0
    }
    if (typeof v === 'string') {
        return /^[1-9][0-9]*$/.test(v)
    }
    return Number.isSafeInteger(v) && v > 0
}


//DESC_EXCHANGE_ID, 訊息中之種類
let DESC_EXCHANGE_ID = 'a positive integer given as a numeric string, a BigInt or a safe integer'


export { DESC_EXCHANGE_ID }
export default isExchangeId
