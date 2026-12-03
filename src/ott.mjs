import ot from 'dayjs'
import utc from 'dayjs/plugin/utc.js'
import timezone from 'dayjs/plugin/timezone.js'
import genClockTZ from 'wsemi/src/genClockTZ.mjs'


ot.extend(utc)
ot.extend(timezone)


let TZ = 'Asia/Taipei'


//clock, 台北時區之時鐘(wsemi genClockTZ), 時間欄位取自Intl, 不經本機時間解析
let clock = genClockTZ(TZ)


let ott = (input) => {
    if (input === undefined || input === null) {
        return ot().tz(TZ)
    }
    return ot.tz(input, TZ)
}


//nowTpeStr、nowTpeStrp, 當下台北時間字串, 不用ott().format(): dayjs之timezone外掛以本機時間之Date承載台北之牆鐘時刻, 該時刻落在主機時區之日光節約空窗或整日被跳過之日時字串偏移
let nowTpeStr = () => clock.iso8()


let nowTpeStrp = () => clock.stamp8()


export default ott
export { ott, nowTpeStr, nowTpeStrp }
