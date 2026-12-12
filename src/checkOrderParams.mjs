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


export { DIG_MIN, DIG_MAX, checkDigits, readOptNum, toPlainNum }
