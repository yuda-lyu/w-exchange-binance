import assert from 'assert'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import { blocked, catchErr, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'


//歷史查詢(History、Trades)之起訖檢測(R-INPUT; 本機假伺服器)
//  timeStart、timeEnd必給(undefined、null即拋); 字串須為存在之時間'YYYY-MM-DDTHH:mm:ss'(不存在之日期、超界時分秒、其他寫法即拋)
//  非字串(Date、毫秒等)照舊交呼叫端之ott; 檢測先於任何請求; 訊息固定、不含輸入值; 兩函數同口徑
describe('歷史查詢之起訖檢測 (本機假伺服器)', function() {

    before(async () => {
        await startFake()
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    let opt = { forceTest: true }
    let T0 = '2024-02-29T00:00:00' //閏日
    let T1 = '2024-02-29T23:59:59'
    let ms0 = Date.parse('2024-02-29T00:00:00+08:00')
    let ms1 = Date.parse('2024-02-29T23:59:59+08:00')

    let ops = [
        { name: 'opBinaContractListOrdersHistory', keys: ['GET /fapi/v1/allOrders', 'GET /fapi/v1/allAlgoOrders'] },
        { name: 'opBinaContractListTradesFilled', keys: ['GET /fapi/v1/userTrades'] },
    ]

    let msg = (name) => `invalid ${name}: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`

    //各請求之startTime、endTime
    let windows = (fx, keys) => {
        return keys.map((k) => fx.reqsOf(k).map((r) => [Number(r.p.startTime), Number(r.p.endTime)]))
    }

    for (let v of ops) {

        describe(v.name, function() {

            let call = (fx, o, ...args) => webina[v.name](fx.st, o, ...args)

            //應拒之值: 於起、訖各試一次, 另一端給合法值; 訊息固定且指出參數, 請求0次
            let rejects = async (bads) => {
                for (let bad of bads) {
                    for (let pos of ['timeStart', 'timeEnd']) {
                        let fx = mkFake()
                        let args = pos === 'timeStart' ? [bad, T1, opt] : [T0, bad, opt]
                        let err = await catchErr(call(fx, ott, ...args))
                        assert.strictEqual(err.message, msg(pos), `${pos}=${String(bad)}`)
                        assert.strictEqual(fx.reqs.length, 0, `${pos}=${String(bad)}須於任何請求前拒`)
                    }
                }
            }

            it('未給(undefined、null)即拋, 不取現在', async function() {
                await rejects([undefined, null])
                //訖未傳(引數省略)
                let fx = mkFake()
                let err = await catchErr(call(fx, ott, T0))
                assert.strictEqual(err.message, msg('timeEnd'))
                assert.strictEqual(fx.reqs.length, 0)
            })

            it('不存在之日期即拋, 不順延', async function() {
                await rejects(['2025-02-30T00:00:00', '2023-02-29T00:00:00', '2025-04-31T12:00:00', '2025-13-01T00:00:00', '2025-00-10T00:00:00', '2025-01-00T00:00:00'])
            })

            it('超界時分秒即拋', async function() {
                await rejects(['2025-01-01T24:00:00', '2025-01-01T23:60:00', '2025-01-01T23:59:60', '2025-01-01T99:99:99'])
            })

            it('標準寫法以外之字串(只有日期、空格分隔、帶毫秒或時差、空字串、非時間)即拋', async function() {
                await rejects(['2025-01-01', '2025-01-01 00:00:00', '2025-01-01T00:00:00.000', '2025-01-01T00:00:00+08:00', '2025-01-01T00:00:00Z', ' 2025-01-01T00:00:00', '2025-01-01T00:00:00 ', '', 'abc', '1700000000000'])
            })

            it('合法字串(含閏日)照送, 起訖為台北時間之毫秒', async function() {
                let fx = mkFake()
                await call(fx, ott, T0, T1, opt)
                assert.deepStrictEqual(windows(fx, v.keys), v.keys.map(() => [[ms0, ms1]]))
            })

            it('Date與毫秒照舊交ott: ott收到原物件, 查詢起訖即其時刻; 與字串混用亦可', async function() {
                for (let [a, b] of [[new Date(ms0), new Date(ms1)], [ms0, ms1], [T0, new Date(ms1)], [ms0, T1], [ott(ms0), ott(ms1)]]) {
                    let got = []
                    let rec = (x) => {
                        got.push(x)
                        return ott(x)
                    }
                    let fx = mkFake()
                    await call(fx, rec, a, b, opt)
                    assert.strictEqual(got[0], a)
                    assert.strictEqual(got[1], b)
                    assert.deepStrictEqual(windows(fx, v.keys), v.keys.map(() => [[ms0, ms1]]))
                }
            })

            it('起不早於訖(合法值)仍拋既有之訊息, 請求0次', async function() {
                for (let args of [[T1, T0], [T0, T0], [ms1, ms0]]) {
                    let fx = mkFake()
                    let err = await catchErr(call(fx, ott, ...args, opt))
                    assert.strictEqual(err.message, 'invalid timeStart: must be earlier than timeEnd')
                    assert.strictEqual(fx.reqs.length, 0)
                }
            })

            it('非函數之ott先於起訖之檢測回報', async function() {
                let fx = mkFake()
                let err = await catchErr(call(fx, 'x', undefined, undefined, opt))
                assert.strictEqual(err.message, 'invalid ott: must be a function')
                assert.strictEqual(fx.reqs.length, 0)
            })

        })

    }

})
