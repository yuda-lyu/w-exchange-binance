import get from 'lodash-es/get.js'
import getOptReader from 'wsemi/src/getOptReader.mjs'


//嚴格讀取設定物件st與參數物件(查單之ids、o)之指定鍵(R-STRICTOPT): 未給(undefined、null)取預設, 給了而無效(含讀取即拋錯)以rd.strict、rd.strictNum於當下拋`invalid <name>.<key>: must be <種類>`(不回顯值); 檢測與訊息皆由wsemi之getOptReader處理
//  各鍵經get取值後交讀取器: 路徑鍵('binance.forTest')、自訂類別之實例與繼承之鍵照讀, 同st其餘各處之get; obj本身之檢測由呼叫端為之
//  呼叫端之opt不經此處: 各入口直接交getOptReader(只讀自有屬性, 每鍵只取一次, 非一般物件即拋)
//內部用: 不列入聚合入口、不入文件, 介面不保證相容
let getStrictReader = (obj, name, keys) => {
    let picked = {}
    for (let key of keys) {
        Object.defineProperty(picked, key, { enumerable: true, get: () => get(obj, key) }) //取值時才讀(每鍵一次), 讀取拋錯由讀取器轉為同一訊息
    }
    return getOptReader('w-exchange-binance', picked, { name })
}


export default getStrictReader
