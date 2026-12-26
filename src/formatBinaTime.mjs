import cdbl from 'wsemi/src/cdbl.mjs'
import isenum from 'wsemi/src/isenum.mjs'


//回傳之時間字串欄(下單類之timeStart與time、History與Trades之timeStr共用, 內部用): v為交易所回覆之時間欄
//須為大於0之毫秒數(數字或十進位之數字字串), 缺欄、null、0、負值、非數值('0x10'等非十進位寫法亦是)皆回''; ott得'Invalid Date'(如超出日期範圍)者亦回''
//未判定即交ott者, 缺欄成'Invalid Date'、null成呼叫當下之時間; 以呼叫端之ott格式化, ott拋錯由呼叫端處置
let formatBinaTime = (ott, v) => {
    if (!isenum(v, { gt: 0 })) {
        return ''
    }
    let s = ott(cdbl(v)).format('YYYY-MM-DDTHH:mm:ss')
    return s === 'Invalid Date' ? '' : s
}


export default formatBinaTime
