import get from 'lodash-es/get.js'
import JSON5 from 'json5'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import fsReadText from 'wsemi/src/fsReadText.mjs'


let fp = `./settings.json`


//讀取工作目錄之設定檔(JSON5; 存放交易所金鑰), 回傳其值; 失敗即拋錯, 不當成沒有設定(R-SETTINGS)
//  不存在: 'settings.json not found', code為ENOENT
//  讀不到(為資料夾、被占用、無權限等): 'failed to read settings.json', code為系統錯誤碼(EISDIR、EBUSY、EPERM等)
//  不是合法JSON5(含空檔): 'invalid settings.json: must be valid JSON5', code為E_INVALID_JSON5, 另附lineNumber、columnNumber(數字)供定位
//訊息固定, 不含路徑與檔案內容; 原錯誤帶有路徑或內容之字元, 故不附於任何屬性(cause雖不可列舉, util.inspect與console仍會展開)
let getSettings = () => {

    let r = fsReadText(fp)
    let j = chkFsResult(r, get(r, 'error.code') === 'ENOENT' ? 'settings.json not found' : 'failed to read settings.json')

    try {
        return JSON5.parse(j)
    }
    catch (err) {
        let { lineNumber, columnNumber } = err
        throw Object.assign(new Error('invalid settings.json: must be valid JSON5'), { code: 'E_INVALID_JSON5', lineNumber, columnNumber })
    }
}


export default getSettings
