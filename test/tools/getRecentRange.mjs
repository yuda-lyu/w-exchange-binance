import addDay from 'wsemi/src/addDay.mjs'
import istime from 'wsemi/src/istime.mjs'
import isp0int from 'wsemi/src/isp0int.mjs'
import { nowTpeStr } from 'w-trade-backtest/src/ott.mjs'


//近nDays日之查詢區間(台北時間'YYYY-MM-DDTHH:mm:ss'): 起訖之時分秒相同, 起日為訖日之曆日前nDays日(wsemi addDay)
//tEnd省略時取當下台北時間; 供連外測試之歷史查詢使用(台北現行無日光節約, 等同前nDays個24小時)
//輸入無效(nDays非0或正整數、tEnd非有效時間、起日超出年份0000~9999)拋錯, 不組出殘缺之字串
let getRecentRange = (nDays, tEnd = nowTpeStr().slice(0, 19)) => {
    if (!isp0int(nDays)) {
        throw new Error('invalid nDays: must be a non-negative integer')
    }
    if (!istime(tEnd)) {
        throw new Error('invalid tEnd: must be a time string')
    }
    let dayStart = addDay(tEnd.slice(0, 10), -nDays)
    if (dayStart === '') {
        throw new Error('invalid nDays: start day must be within years 0000 to 9999')
    }
    return { tStart: `${dayStart}T${tEnd.slice(11)}`, tEnd }
}


export default getRecentRange
