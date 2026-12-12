import iseint from 'wsemi/src/iseint.mjs'
import isenum from 'wsemi/src/isenum.mjs'


//下單參數之判定(R-ORDERPARAM): 位數、數量、價格、金額等決定下單內容之參數, 給了而無效即拒(dspec〈輸入參數之檢測機制〉K3之例外: 影響下單數量或金額), 一律於送出任何請求之前判定, 其後只用轉換值


//小數位數之有效範圍(含端點): 本套件getContractRule既有之界(0~100), 亦即wsemi dig、iseint之use:'digits'與toFixed之範圍;
//超出者格式化函數靜默改用0位(dig)或拋RangeError(padEnd、toFixed、BigInt), 即位數無效而下單內容被靜默改變或於送單後才拋錯之根因.
//幣安之實際精度(交易規則之pricePrecision、quantityPrecision, baseAssetPrecision、quotePrecision為8)較此為窄, 超出者交易所以-1111拒(確定未執行), 非本套件靜默改變
let DIG_MIN = 0
let DIG_MAX = 100


/**
 * 檢測小數位數: 有效整數(數字或數字字串, wsemi之iseint判定)且介於0~100, 通過即回轉換後之Number; 無效即拋(訊息不回顯值)
 *
 * @param {*} v 輸入位數
 * @param {String} name 參數名, 用於訊息
 * @returns {Number} 回傳位數
 */
let checkDigits = (v, name) => {
    if (!iseint(v, { min: DIG_MIN, max: DIG_MAX })) {
        throw new Error(`invalid ${name}: must be an integer from ${DIG_MIN} to ${DIG_MAX}`)
    }
    return Number(v)
}


/**
 * 讀選填而影響下單數量或金額之數值(下限、門檻): 未給(undefined、null、'')回null; 給了須為有效數字(wsemi之isenum判定), 回轉換後之Number; 無效即拋, 不視為未給(訊息不回顯值)
 *
 * ''沿用本套件既有之「未設定」(設定物件之讀取預設值), 不視為給了
 *
 * @param {*} v 輸入值
 * @param {String} name 參數名, 用於訊息
 * @returns {Number|null} 回傳數值, 未給為null
 */
let readOptNum = (v, name) => {
    if (v === undefined || v === null || v === '') {
        return null
    }
    if (!isenum(v)) {
        throw new Error(`invalid ${name}: must be a valid number`)
    }
    return Number(v)
}


//一般十進位寫法: 無正負號、無指數、整數與小數部分皆有數字(小數部分可省)
let RE_PLAIN = /^\d+(\.\d+)?$/


//有效數字字串之拆解: 正負號、整數部分、小數部分、指數
let RE_PARTS = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/


/**
 * 送單之數值(數量、價格): 輸入須已通過isenum. 一般十進位寫法之字串回去頭尾空白之原字串, 數字之String為一般十進位者回原數字(SDK以String送出), 兩者送出之內容與原輸入相同;
 * 其餘(帶正負號、科學記號、省略整數或小數部分之字串, 及String為指數形之數字如5e-7)展開為一般十進位字串, 以十進位逐位搬移, 不經浮點, 值與輸入相同
 *
 * @param {Number|String} v 輸入有效數字
 * @returns {Number|String} 回傳送單之數值
 */
let toPlainNum = (v) => {
    let bNum = typeof v === 'number'
    let s = bNum ? String(v) : String(v).trim()
    if (RE_PLAIN.test(s)) {
        return bNum ? v : s
    }
    let m = RE_PARTS.exec(s)
    let sign = m[1] === '-' ? '-' : ''
    let a = m[2] || ''
    let b = m[3] || ''
    let ds = a + b //全部數字
    let p = a.length + (m[4] ? Number(m[4]) : 0) //小數點位於ds之第p位之後
    if (p < 1) {
        ds = '0'.repeat(1 - p) + ds
        p = 1
    }
    if (p > ds.length) {
        ds = ds + '0'.repeat(p - ds.length)
    }
    let ip = ds.slice(0, p).replace(/^0+(?=\d)/, '')
    let fp = ds.slice(p)
    return sign + (fp.length > 0 ? `${ip}.${fp}` : ip)
}


//十進位定點(R-ORDERPARAM-07): 值 = m × 10^-s(m為非負BigInt, s為非負整數); 送單之數量與價格、上限之比較一律以此計算, 不經浮點之乘除與捨入
let DEC_ONE = { m: BigInt(1), s: 0 } //不寫1n: jsdoc(發布流程)對頂層物件字面值做JSON.stringify, 遇BigInt字面值即崩潰


/**
 * 非負之有限數或定點字串轉十進位定點{m,s}, 數字以String之最短表示為準; 帶正負號、空白、省略整數部分、大寫E者拋錯(訊息不回顯值), 送單之值先經toPlainNum
 *
 * @param {Number|String} v 輸入值
 * @returns {Object} 回傳{m,s}
 */
let decOf = (v) => {
    let r = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(v))
    if (r === null) {
        throw new Error(`invalid number: must be a non-negative finite decimal`)
    }
    let fp = r[2] || ''
    let ex = r[3] ? parseInt(r[3], 10) : 0
    let m = BigInt(r[1] + fp)
    let s = fp.length - ex
    if (s < 0) {
        m = m * 10n ** BigInt(-s)
        s = 0
    }
    return { m, s }
}
let decMul = (a, b) => ({ m: a.m * b.m, s: a.s + b.s })
let decAdd1 = (a, sign = 1) => ({ m: 10n ** BigInt(a.s) + BigInt(sign) * a.m, s: a.s }) //1 + sign × a, sign為1或-1, 呼叫端須保證結果非負
let decGt = (a, b) => a.m * 10n ** BigInt(b.s) > b.m * 10n ** BigInt(a.s)


/**
 * a ÷ b 取至小數第d位之步數(BigInt, 值 = 步數 × 10^-d): 預設向下取整(截位), bHalfUp為true時四捨五入(恰為半數者進位); b為0拋RangeError
 *
 * @param {Object} a 被除數{m,s}
 * @param {Object} b 除數{m,s}
 * @param {Number} d 小數位數, 須已經checkDigits
 * @param {Boolean} [bHalfUp=false] 是否四捨五入
 * @returns {BigInt} 回傳步數
 */
let decDivInt = (a, b, d, bHalfUp = false) => {
    let num = a.m * 10n ** BigInt(b.s + d)
    let den = b.m * 10n ** BigInt(a.s)
    if (bHalfUp) {
        return (num * 2n + den) / (den * 2n)
    }
    return num / den
}


/**
 * 步數k(非負BigInt)轉小數位數為d之定點字串, 如decStr(29n, 2)為'0.29'
 *
 * @param {BigInt} k 步數
 * @param {Number} d 小數位數
 * @returns {String} 回傳定點字串
 */
let decStr = (k, d) => {
    let s = k.toString().padStart(d + 1, '0')
    return d > 0 ? `${s.slice(0, s.length - d)}.${s.slice(s.length - d)}` : s
}


//送單之數值(已通過isenum之數字或字串)轉十進位定點
let decOfNum = (v) => decOf(toPlainNum(v))


/**
 * 送單之數量: num ÷ den 向下取整至小數第d位(十進位截位, 商恰落在步長上者不少1個步長), 回定點字串; num、den須為已通過isenum之非負數, den為0拋RangeError
 *
 * @param {Number|String} num 被除數(如下單金額、成交量)
 * @param {Number|String} den 除數(如限價; 不需相除者給1)
 * @param {Number} d 數量之小數位數, 須已經checkDigits
 * @returns {String} 回傳數量字串
 */
let calcFloorQty = (num, den, d) => decStr(decDivInt(decOfNum(num), decOfNum(den), d, false), d)


/**
 * 送單之止盈止損價: (1 + sign × r) × num ÷ den 四捨五入至小數第d位(十進位, 恰為半數者進位), 回定點字串; r須已檢測為0 < r < 1
 *
 * @param {Number|String} r 止盈或止損比例
 * @param {Number} sign 1(價格上方)或-1(價格下方)
 * @param {Number|String} num 被除數(如價格、成交金額)
 * @param {Number|String} den 除數(如成交量; 不需相除者給1)
 * @param {Number} d 價格之小數位數, 須已經checkDigits
 * @returns {String} 回傳價格字串
 */
let calcProtectPrice = (r, sign, num, den, d) => decStr(decDivInt(decMul(decAdd1(decOfNum(r), sign), decOfNum(num)), decOfNum(den), d, true), d)


/**
 * 判定十進位定點字串(一般十進位寫法, 如decStr、calcFloorQty之回傳)是否為0: 以字串判定(不含1~9即為0), 不經浮點(極小之非0值仍非0)
 *
 * @param {String} s 一般十進位字串
 * @returns {Boolean} 回傳是否為0
 */
let decIsZero = (s) => !/[1-9]/.test(s)


//十進位定點去小數尾端之0(整數部分不動): 0.0100 → 0.01, 1.00 → 1, 100 → 100
let decTrim = (a) => {
    let m = a.m
    let s = a.s
    while (s > 0 && m % BigInt(10) === BigInt(0)) {
        m = m / BigInt(10)
        s = s - 1
    }
    return { m, s }
}


/**
 * 讀選填之opt.symbolRule(呼叫端注入之交易規則, 與交易所filters同語意): 未給(undefined、null)回null; 給了須為物件且
 *   tickSize(價格跳動單位, PRICE_FILTER.tickSize)與stepSize(數量步長, LOT_SIZE或MARKET_LOT_SIZE之stepSize)為大於0之有效數字(wsemi之isenum判定: 數字或十進位字串; 指數形依toPlainNum展開, 與送單之數值同一語意),
 *   minNotional(最小名義價值)未給(undefined、null)為null, 給了須為非負之有效數字(0表不限); 其餘欄位忽略; 無效即拋(訊息固定, 不回顯值, 讀取即拋錯之物件亦以固定訊息拒)
 * 各欄只讀取一次(檢測之值即使用之值); 回傳之tick、step已去小數尾端之0(0.0100與0.01同), 供步長倍數之取位(送出之字串以步長之小數位數格式化)
 *
 * @param {*} v opt.symbolRule
 * @param {String} [name='opt.symbolRule'] 參數名, 用於訊息
 * @returns {Object|null} 回傳{tick,step,minNotional}(十進位定點{m,s}, minNotional未給為null), 未給為null
 */
let readSymbolRule = (v, name = 'opt.symbolRule') => {
    if (v === undefined || v === null) {
        return null
    }
    let o = null
    try {
        if (typeof v === 'object' && !Array.isArray(v)) {
            o = { tickSize: v.tickSize, stepSize: v.stepSize, minNotional: v.minNotional }
        }
    }
    catch (err) {
        o = null
    }
    if (o === null) {
        throw new Error(`invalid ${name}: must be an object`)
    }
    if (!isenum(o.tickSize, { gt: 0 })) {
        throw new Error(`invalid ${name}.tickSize: must be a positive number`)
    }
    if (!isenum(o.stepSize, { gt: 0 })) {
        throw new Error(`invalid ${name}.stepSize: must be a positive number`)
    }
    let bMin = !(o.minNotional === undefined || o.minNotional === null)
    if (bMin && !isenum(o.minNotional, { min: 0 })) {
        throw new Error(`invalid ${name}.minNotional: must be a non-negative number`)
    }
    return {
        tick: decTrim(decOfNum(o.tickSize)),
        step: decTrim(decOfNum(o.stepSize)),
        minNotional: bMin ? decOfNum(o.minNotional) : null,
    }
}


/**
 * 讀選填之位數設定(opt.symbolRule給了時, st.digXxx不再決定送出之精度而可不給): bNeed為true時同checkDigits(必給); 為false時未給(undefined、null、'')回null, 給了仍須為0~100之有效整數(給了而無效即拒, 不因不使用而放過)
 *
 * @param {*} v 輸入位數
 * @param {String} name 參數名, 用於訊息
 * @param {Boolean} bNeed 是否必給
 * @returns {Number|null} 回傳位數, 未給為null
 */
let readOptDigits = (v, name, bNeed) => {
    if (!bNeed && (v === undefined || v === null || v === '')) {
        return null
    }
    return checkDigits(v, name)
}


//步長之整數倍(R-ORDERPARAM-08): 值 = 步數 × step; a ÷ b 之步數為 a ÷ (b × step) 取整(截位或四捨五入), 沿用decDivInt(位數取0)
let decStepK = (a, b, step, bHalfUp) => decDivInt(a, decMul(b, step), 0, bHalfUp)


//步數k轉步長之整數倍之定點字串(小數位數同step), 如k為3、step為0.25得'0.75'
let decStepStr = (k, step) => decStr(k * step.m, step.s)


/**
 * 送單之數量(步長版): num ÷ den 向下取整至step之整數倍(十進位截位, 商恰落在步長上者不少1個步長), 回以step之小數位數格式化之定點字串; num、den須為已通過isenum之非負數, den為0拋RangeError
 *
 * @param {Number|String} num 被除數(如下單金額、成交量)
 * @param {Number|String} den 除數(如限價; 不需相除者給1)
 * @param {Object} step 步長{m,s}, 取自readSymbolRule之step
 * @returns {String} 回傳數量字串
 */
let calcFloorQtyStep = (num, den, step) => decStepStr(decStepK(decOfNum(num), decOfNum(den), step, false), step)


/**
 * 送單之價格(跳動版): v 四捨五入至tick之整數倍(十進位, 恰為半數者進位), 回以tick之小數位數格式化之定點字串; v須為已通過isenum之非負數
 *
 * @param {Number|String} v 價格
 * @param {Object} tick 跳動單位{m,s}, 取自readSymbolRule之tick
 * @returns {String} 回傳價格字串
 */
let calcRoundStep = (v, tick) => decStepStr(decStepK(decOfNum(v), DEC_ONE, tick, true), tick)


/**
 * 送單之止盈止損價(跳動版): (1 + sign × r) × num ÷ den 四捨五入至tick之整數倍(十進位, 恰為半數者進位), 回以tick之小數位數格式化之定點字串; r須已檢測為0 < r < 1
 *
 * @param {Number|String} r 止盈或止損比例
 * @param {Number} sign 1(價格上方)或-1(價格下方)
 * @param {Number|String} num 被除數(如價格、成交金額)
 * @param {Number|String} den 除數(如成交量; 不需相除者給1)
 * @param {Object} tick 跳動單位{m,s}, 取自readSymbolRule之tick
 * @returns {String} 回傳價格字串
 */
let calcProtectPriceStep = (r, sign, num, den, tick) => decStepStr(decStepK(decMul(decAdd1(decOfNum(r), sign), decOfNum(num)), decOfNum(den), tick, true), tick)


/**
 * 數量 × 價格是否小於最小名義價值(十進位精確比較, 恰等於者不算不足); minNotional為null(未給)回false
 *
 * @param {Object|null} minNotional 最小名義價值{m,s}, 取自readSymbolRule之minNotional
 * @param {Number|String} qty 數量(已通過isenum)
 * @param {Number|String} price 價格(已通過isenum)
 * @returns {Boolean} 回傳是否不足
 */
let isBelowMinNotional = (minNotional, qty, price) => minNotional !== null && decGt(minNotional, decMul(decOfNum(qty), decOfNum(price)))


export { DIG_MIN, DIG_MAX, checkDigits, readOptNum, toPlainNum, DEC_ONE, decOf, decMul, decAdd1, decGt, decDivInt, decStr, calcFloorQty, calcProtectPrice, decIsZero, readSymbolRule, readOptDigits, calcFloorQtyStep, calcRoundStep, calcProtectPriceStep, isBelowMinNotional }
