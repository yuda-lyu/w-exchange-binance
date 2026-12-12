import get from 'lodash-es/get.js'
import isenum from 'wsemi/src/isenum.mjs'
import { DEC_ONE, checkDigits, decDivInt, decGt, decMul, decOf, decStr, readOptNum, toPlainNum } from './checkOrderParams.mjs'


//數字轉為放大1e8之BigInt整數, 供整數運算避免浮點誤差(標記價API回傳至多8位小數); 以十進位定點放大, 逾8位小數者第8位四捨五入(恰為半數者進位), 不經浮點之乘法
let toBig = (v) => {
    return decDivInt(decOf(toPlainNum(v)), DEC_ONE, 8, true)
}


//notional非有效數字或<=0視為未設定(呼叫端已以readOptNum判定給了而無效者)
let hasNotional = (notional) => {
    return isenum(notional) && Number(notional) > 0
}


//檢查下單金額不低於最小名義價值notional, 未設定notional則不檢
//供opBinaContractMarket於任何API呼叫前先檢, calcContractQuantity內亦再檢
let checkUTradeNotional = (uTrade, notional) => {
    if (!hasNotional(notional)) {
        return
    }
    if (Number(uTrade) < Number(notional)) {
        throw new Error(`invalid uTrade: must not be less than notional`)
    }
}


//依下單金額與價格計算合約下單數量, 回傳小數位數為digContractQuantity之字串
//先向下取整至step(10^-digContractQuantity); 取整後名義(價格*數量)低於notional時只補1個step
//因uTrade>=notional, 補1個step後名義必>uTrade>=notional, 故數量至多比uTrade多1個step
//取整後不足quantityLow或為0則拋錯不補量, 避免金額遠不足1個step時被放大成1個step
//交易所之MIN_NOTIONAL對MARKET單以標記價計算, 不足回-4164; reduce-only單(止盈止損)不受限
//參數判定(R-ORDERPARAM): uTrade、price須為大於0之有效數字, digContractQuantity須為0~100之有效整數, opt.quantityLow、opt.notional未給(undefined、null、'')不檢、給了須為有效數字; 無效即拋, 其後只用轉換值
let calcContractQuantity = (uTrade, price, digContractQuantity, opt = {}) => {

    //check
    if (!isenum(uTrade, { gt: 0 })) {
        throw new Error(`invalid uTrade: must be a positive number`)
    }
    if (!isenum(price, { gt: 0 })) {
        throw new Error(`invalid price: must be a positive number`)
    }
    let d = checkDigits(digContractQuantity, 'digContractQuantity')

    //quantityLow, notional, 未給則不檢(null)
    let quantityLow = readOptNum(get(opt, 'quantityLow'), 'opt.quantityLow')
    let notional = readOptNum(get(opt, 'notional'), 'opt.notional')

    //轉換值
    uTrade = Number(uTrade)
    price = Number(price)

    //check
    checkUTradeNotional(uTrade, notional)

    //整數運算: U=uTrade*1e8, P=price*1e8, D=10^d, 取整步數k=floor(U*D/P), BigInt除法即無條件捨去
    //須用**次方而非^: JS的^是XOR會把數量級錯位
    let U = toBig(uTrade)
    let P = toBig(price)
    let D = BigInt(10) ** BigInt(d)
    let k = U * D / P

    //toQuantity, 步數轉定點字串(十進位, 不經浮點之除法)
    let toQuantity = (kk) => {
        return decStr(kk, d)
    }

    //quantity
    let quantity = toQuantity(k)

    //check quantityLow, 不足則拋錯不補量
    if (quantityLow !== null && Number(quantity) < quantityLow) {
        throw new Error(`invalid quantity: must not be less than quantityLow`)
    }
    if (k <= BigInt(0)) {
        throw new Error(`invalid quantity: must be greater than 0`)
    }

    //補量, 名義<notional等價於P*k<N*D
    if (hasNotional(notional)) {
        let N = toBig(notional)
        if (P * k < N * D) {
            k = k + BigInt(1)
            quantity = toQuantity(k)
        }
        //補1個step後必滿足, 此處防呆避免送出必被拒之單
        if (P * k < N * D) {
            throw new Error(`invalid quantity: price times quantity must not be less than notional`)
        }
    }

    return quantity
}


//依下單金額與價格計算合約下單數量之步長版(opt.symbolRule給了時, R-ORDERPARAM-08), 回傳以步長之小數位數格式化之字串
//同calcContractQuantity之參數判定、門檻(quantityLow、notional)與補1個step之規則, 差別只在數量取交易所之步長(非10冪亦可: step為readSymbolRule之step{m,s}), 不再取digContractQuantity;
//金額、價格、名義價值以十進位精確計算(不經1e8之放大取位, 標記價至多8位小數時與位數寫法逐位相同)
let calcContractQuantityStep = (uTrade, price, step, opt = {}) => {

    //check
    if (!isenum(uTrade, { gt: 0 })) {
        throw new Error(`invalid uTrade: must be a positive number`)
    }
    if (!isenum(price, { gt: 0 })) {
        throw new Error(`invalid price: must be a positive number`)
    }

    //quantityLow, notional, 未給則不檢(null)
    let quantityLow = readOptNum(get(opt, 'quantityLow'), 'opt.quantityLow')
    let notional = readOptNum(get(opt, 'notional'), 'opt.notional')

    //check
    checkUTradeNotional(Number(uTrade), notional)

    //步數k = floor(uTrade ÷ price ÷ step), 十進位截位
    let U = decOf(toPlainNum(uTrade))
    let P = decOf(toPlainNum(price))
    let k = decDivInt(U, decMul(P, step), 0, false)
    let toQuantity = (kk) => decStr(kk * step.m, step.s)
    let quantity = toQuantity(k)

    //check quantityLow, 不足則拋錯不補量
    if (quantityLow !== null && Number(quantity) < quantityLow) {
        throw new Error(`invalid quantity: must not be less than quantityLow`)
    }
    if (k <= BigInt(0)) {
        throw new Error(`invalid quantity: must be greater than 0`)
    }

    //補量, 名義 < notional 時只補1個step
    if (hasNotional(notional)) {
        let N = decOf(toPlainNum(notional))
        let short = (kk) => decGt(N, decMul(decMul({ m: kk, s: 0 }, step), P))
        if (short(k)) {
            k = k + BigInt(1)
            quantity = toQuantity(k)
        }
        //補1個step後必滿足, 此處防呆避免送出必被拒之單
        if (short(k)) {
            throw new Error(`invalid quantity: price times quantity must not be less than notional`)
        }
    }

    return quantity
}


export { checkUTradeNotional, calcContractQuantityStep }
export default calcContractQuantity
