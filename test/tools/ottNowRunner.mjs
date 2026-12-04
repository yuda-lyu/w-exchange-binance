//以固定之瞬時與主機時區取w-trade-backtest/src/ott.mjs之「現在」字串, 供unit-ott.test.mjs以子行程呼叫(主機時區由呼叫端以env.TZ指定, 本檔不帶.test.中綴, 不會被mocha當測試檔抓取)
//  用法: node test/tools/ottNowRunner.mjs <ISO瞬時字串之JSON陣列> [<ott.mjs之file URL>]
//  輸出(JSON): offsets(本機於2025-01-01、2025-07-01之getTimezoneOffset, 供呼叫端確認env.TZ已生效)、rows(逐瞬時之nowTpeStr、nowTpeStrp、近3日區間)
//  第二引數供以另一份ott.mjs(如改前副本)比對(省略即w-trade-backtest/src/ott.mjs); 近3日區間一律取本套件之test/tools/getRecentRange.mjs


let ats = JSON.parse(process.argv[2])
let urlOtt = process.argv[3] || 'w-trade-backtest/src/ott.mjs'
let RealDate = Date
let offsets = [new RealDate(2025, 0, 1).getTimezoneOffset(), new RealDate(2025, 6, 1).getTimezoneOffset()]
let fixed = 0


//FixedDate, 無參數之建構與now()固定於指定瞬時, 其餘行為同原生Date
class FixedDate extends RealDate {
    constructor(...args) {
        if (args.length === 0) {
            super(fixed)
        }
        else {
            super(...args)
        }
    }

    static now() {
        return fixed
    }
}
globalThis.Date = FixedDate


let m = await import(urlOtt)
let { default: getRecentRange } = await import('./getRecentRange.mjs')


let rows = ats.map((at) => {
    fixed = RealDate.parse(at)
    return { at, nowTpeStr: m.nowTpeStr(), nowTpeStrp: m.nowTpeStrp(), recent: getRecentRange(3) }
})


process.stdout.write(JSON.stringify({ offsets, rows }))
