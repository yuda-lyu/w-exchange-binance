import isstr from 'wsemi/src/isstr.mjs'
import istime from 'wsemi/src/istime.mjs'


//歷史查詢起訖之檢測(History、Trades共用, 內部用): 必要參數, 未給(undefined、null)即拋; 字串須為存在之時間'YYYY-MM-DDTHH:mm:ss'
//非字串(Date、毫秒等)照舊交呼叫端之ott; 本檢測先於ott: 未給時ott取現在, 呼叫端之ott另有順延不存在之日期者, 查詢範圍靜默改變, 故限定於此, 不依ott之解讀
let checkTimeInput = (v, name) => {
    if (v === undefined || v === null || (isstr(v) && !istime(v))) {
        throw new Error(`invalid ${name}: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`)
    }
}


export default checkTimeInput
