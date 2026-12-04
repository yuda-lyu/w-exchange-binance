//子行程(測試用, 供api-binaFakeHostTz.test.mjs呼叫): 主機時區由呼叫端以env.TZ指定, ott一律取w-trade-backtest/src/ott.mjs, 對本機假伺服器呼叫歷史查詢與下單類, 以一行JSON輸出
//  node test/tools/hostTzRun.mjs <JSON: { ranges, rejects, times, opTime }>
//  輸出: offsets(本機於2025-01-01、2025-07-01之getTimezoneOffset)、ranges(各查詢送出之[startTime,endTime])、rejects(拋錯訊息與請求數)、
//        history與trades(回傳之[time, timeStr])、market與spotMarket與spotLimit(回傳之時間欄)、blocked(連外嘗試數)
//  本檔自起本機假伺服器(固定埠), 呼叫端不得同時起假伺服器
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../../src/WExchangeBinance.mjs'
import { blocked, mkFake, startFake, stopFake } from './binaFakeServer.mjs'


let cfg = JSON.parse(process.argv[2])
let opt = { forceTest: true }
let OPS = [
    { id: 'history', name: 'opBinaContractListOrdersHistory', keys: ['GET /fapi/v1/allOrders', 'GET /fapi/v1/allAlgoOrders'] },
    { id: 'trades', name: 'opBinaContractListTradesFilled', keys: ['GET /fapi/v1/userTrades'] },
]


//kind: str原樣, ms轉毫秒, date轉Date物件(ISO字串須帶時差)
let toArg = (kind, v) => {
    if (kind === 'ms') {
        return Date.parse(v)
    }
    if (kind === 'date') {
        return new Date(Date.parse(v))
    }
    return v
}


let out = {
    offsets: [new Date(2025, 0, 1).getTimezoneOffset(), new Date(2025, 6, 1).getTimezoneOffset()],
    ranges: [],
    rejects: [],
}


await startFake()
try {

    //查詢起訖; 成功者err為null, 拋錯者(含空訊息)記其訊息字串, 由呼叫端之斷言呈現, 不中止其餘
    for (let r of cfg.ranges) {
        for (let op of OPS) {
            let fx = mkFake()
            let err = await webina[op.name](fx.st, ott, toArg(r.kind, r.start), toArg(r.kind, r.end), opt).then(() => null, (e) => String(e.message))
            let sent = op.keys.map((k) => fx.reqsOf(k).map((q) => [Number(q.p.startTime), Number(q.p.endTime)]))
            out.ranges.push({ id: r.id, op: op.id, err, sent })
        }
    }

    //拒絕之起訖: 訊息與請求數
    for (let r of cfg.rejects) {
        for (let op of OPS) {
            let fx = mkFake()
            let msg = await webina[op.name](fx.st, ott, r.start, r.end, opt).then(() => 'resolved', (e) => e.message)
            out.rejects.push({ id: r.id, op: op.id, msg, nReq: fx.reqs.length })
        }
    }

    //回傳之時間字串: History(普通單與algo單)、Trades
    let msTimes = cfg.times.map((s) => Date.parse(s))
    let T0 = '2025-03-01T00:00:00'
    let T1 = '2025-03-02T00:00:00'
    //updateTime刻意與下單時刻不同: timeStr須取下單時刻(普通單time、algo單createTime)
    let fxH = mkFake()
    msTimes.forEach((ms) => {
        fxH.ex.addOrder({ time: ms, updateTime: ms + 5400000 })
        fxH.ex.addAlgo({ createTime: ms, updateTime: ms + 7200000 })
    })
    out.history = (await webina.opBinaContractListOrdersHistory(fxH.st, ott, T0, T1, opt)).map((o) => [o.time, o.timeStr, o.isAlgo])
    let fxT = mkFake()
    fxT.on('GET /fapi/v1/userTrades', [{
        reply: {
            status: 200,
            body: msTimes.map((ms, i) => ({ id: i + 1, orderId: i + 10, time: ms, side: 'BUY', positionSide: 'LONG', price: '3000', qty: '0.007', quoteQty: '21', commission: '0', commissionAsset: 'USDT', realizedPnl: '0', maker: false, buyer: true })),
        },
    }])
    out.trades = (await webina.opBinaContractListTradesFilled(fxT.st, ott, T0, T1, opt)).map((o) => [o.time, o.timeStr])

    //下單類之時間欄: 交易所回覆之時間改為指定瞬時
    let opMs = Date.parse(cfg.opTime)
    let withTime = (field) => [{ exec: true, reply: (ctx, o) => ({ status: 200, body: { ...o.body, [field]: opMs } }) }]
    let fxM = mkFake()
    fxM.on('POST /fapi/v1/order', withTime('updateTime'))
    let rm = await webina.opBinaContractMarket(fxM.st, ott, 'long', `tz-${process.pid}-m`, 22, 0.04, 0.02, opt)
    out.market = rm.timeStart
    let fxS = mkFake()
    fxS.on('POST /api/v3/orderList/oco', withTime('transactionTime'))
    let rs = await webina.opBinaSpotMarket(fxS.st, ott, `tz-${process.pid}-s`, 10, 0.04, 0.02, opt)
    out.spotMarket = rs.timeStart
    let fxL = mkFake()
    fxL.on('POST /api/v3/orderList/otoco', withTime('transactionTime'))
    let rl = await webina.opBinaSpotLimit(fxL.st, ott, `tz-${process.pid}-l`, 3000, 10, 0.04, 0.02, opt)
    out.spotLimit = [rl.time, rl.timeStart]

    out.blocked = blocked.length
}
finally {
    await stopFake()
}


console.log(JSON.stringify(out))
