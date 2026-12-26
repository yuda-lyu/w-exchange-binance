import assert from 'assert'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import { blocked, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'


//回傳之時間字串欄(下單類之timeStart與time、History與Trades之timeStr; 規則見sgud/rule/rulebook.md之R-DATE; 本機假伺服器)
//  交易所之時間欄為正的毫秒數(數字或數字字串)時, 以呼叫端之ott格式化為台北時間'YYYY-MM-DDTHH:mm:ss';
//  缺欄、null、0、負值、非數值、超出日期範圍者回'', 不得為'Invalid Date'、1970年或呼叫當下之時間; 各函數同口徑
describe('回傳時間字串欄之缺值 (本機假伺服器)', function() {
    this.timeout(180000)

    let opt = { forceTest: true }
    let MISSING = Symbol('missing') //缺欄

    //[代號, 交易所回覆之欄位值, 期望之時間字串]; 期望值以固定時差之字串給出, 與被測碼無關
    let cases = [
        ['missing', MISSING, ''],
        ['null', null, ''],
        ['zero', 0, ''],
        ['zeroStr', '0', ''],
        ['negative', -1, ''],
        ['empty', '', ''],
        ['text', 'abc', ''],
        ['hexStr', '0x18BCFE56800', ''], //非十進位寫法不是毫秒數字字串(R-DATE規則6)
        ['binStr', '0b11', ''],
        ['octStr', '0o17', ''],
        ['bool', true, ''],
        ['object', {}, ''],
        ['array', [5], ''],
        ['huge', 1e20, ''], //超出安全整數, SDK之JSON解析得BigInt
        ['beyondDate', 8700000000000000, ''], //安全整數而超出Date範圍, ott得'Invalid Date'
        ['ms', Date.parse('2026-03-05T10:11:12+08:00'), '2026-03-05T10:11:12'],
        ['msStr', String(Date.parse('2025-11-07T23:59:58+08:00')), '2025-11-07T23:59:58'],
    ]

    let setField = (body, field, v) => {
        let b = { ...body }
        if (v === MISSING) {
            delete b[field]
        }
        else {
            b[field] = v
        }
        return b
    }

    //下單類: 各函數、其回覆之端點與時間欄、回傳之欄名
    let ops = [
        {
            name: 'opBinaContractMarket',
            key: 'POST /fapi/v1/order',
            field: 'updateTime',
            outs: ['timeStart'],
            run: (fx, i) => webina.opBinaContractMarket(fx.st, ott, 'long', `rt-${process.pid}-m${i}`, 22, 0.04, 0.02, opt),
        },
        {
            name: 'opBinaContractMarketUnits',
            key: 'POST /fapi/v1/order',
            field: 'updateTime',
            outs: ['timeStart'],
            run: (fx, i) => webina.opBinaContractMarketUnits(fx.st, ott, 'long', `rt-${process.pid}-u${i}`, 1, 0.04, 0.02, { forceTest: true, maxNotional: 100 }),
        },
        {
            name: 'opBinaSpotMarket',
            key: 'POST /api/v3/orderList/oco',
            field: 'transactionTime',
            outs: ['timeStart'],
            run: (fx, i) => webina.opBinaSpotMarket(fx.st, ott, `rt-${process.pid}-s${i}`, 10, 0.04, 0.02, opt),
        },
        {
            name: 'opBinaSpotLimit',
            key: 'POST /api/v3/orderList/otoco',
            field: 'transactionTime',
            outs: ['time', 'timeStart'],
            run: (fx, i) => webina.opBinaSpotLimit(fx.st, ott, `rt-${process.pid}-l${i}`, 3000, 10, 0.04, 0.02, opt),
        },
    ]

    //各情境以API key隔離, 併行送出; results[函數名][代號] = Promise.allSettled之結果
    let results = {}

    before(async () => {
        await startFake()
        let jobs = []
        for (let op of ops) {
            results[op.name] = {}
            cases.forEach(([id, v], i) => {
                let fx = mkFake()
                fx.on(op.key, [{ exec: true, reply: (ctx, out) => ({ status: 200, body: setField(out.body, op.field, v) }) }])
                jobs.push(Promise.allSettled([op.run(fx, i)]).then(([s]) => {
                    results[op.name][id] = { ...s, nHit: fx.count(op.key) }
                }))
            })
        }
        await Promise.all(jobs)
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    for (let op of ops) {

        it(`${op.name}: 回傳之${op.outs.join('、')}, 缺值者為''且不記格式化失敗`, () => {
            let got = cases.map(([id]) => {
                let s = results[op.name][id]
                assert.strictEqual(s.status, 'fulfilled', `${id}: ${s.reason && s.reason.message}`)
                assert.strictEqual(s.nHit, 1, `${id}: 前提: 時間欄改寫之回覆確實被取用`)
                return [id, ...op.outs.map((k) => s.value[k]), (s.value.notes || []).includes('timeStart:formatFailed')]
            })
            let exp = cases.map(([id, , str]) => [id, ...op.outs.map(() => str), false])
            assert.deepStrictEqual(got, exp)
        })

    }

    let T0 = '2026-03-01T00:00:00'
    let T1 = '2026-03-02T00:00:00'

    it(`opBinaContractListOrdersHistory: 普通單(time)與algo單(createTime)之timeStr, 缺值者為''`, async () => {
        let fx = mkFake()
        cases.forEach(([id, v], i) => {
            let o = fx.ex.addOrder({ orderId: 1000 + i, clientOrderId: `rt-n${i}_ENTRY` })
            let a = fx.ex.addAlgo({ algoId: 2000 + i, clientAlgoId: `rt-a${i}_TP` })
            if (v === MISSING) {
                delete o.time
                delete a.createTime
            }
            else {
                o.time = v
                a.createTime = v
            }
        })
        let rows = await webina.opBinaContractListOrdersHistory(fx.st, ott, T0, T1, opt)
        let strOf = (orderId, isAlgo) => rows.filter((r) => r.orderId === String(orderId) && r.isAlgo === isAlgo).map((r) => r.timeStr)
        let got = cases.map(([id], i) => [id, strOf(1000 + i, false), strOf(2000 + i, true)])
        let exp = cases.map(([id, , str]) => [id, [str], [str]])
        assert.deepStrictEqual(got, exp)
    })

    it(`opBinaContractListTradesFilled: timeStr, 缺值者為''`, async () => {
        let fx = mkFake()
        let body = cases.map(([, v], i) => setField({ id: 3000 + i, orderId: 4000 + i, time: 0, side: 'BUY', positionSide: 'LONG', price: '3000', qty: '0.007', quoteQty: '21', commission: '0', commissionAsset: 'USDT', realizedPnl: '0', maker: false, buyer: true }, 'time', v))
        fx.on('GET /fapi/v1/userTrades', [{ reply: { status: 200, body } }])
        let rows = await webina.opBinaContractListTradesFilled(fx.st, ott, T0, T1, opt)
        let got = cases.map(([id], i) => [id, rows.filter((r) => r.id === String(3000 + i)).map((r) => r.timeStr)])
        let exp = cases.map(([id, , str]) => [id, [str]])
        assert.deepStrictEqual(got, exp)
    })

})
