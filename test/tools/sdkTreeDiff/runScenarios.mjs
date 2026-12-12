// SDK 升版對拍用(規則 R-SDK): 於「某一棵相依樹」下依序跑固定之假伺服器情境, 輸出每個情境之請求(含標頭原序列)、回應、
// 本套件函數之回傳或錯誤, 供 cmpRuns.mjs 比對新舊兩棵樹. 只連本機假伺服器(掛網路守門), 不連外.
// 用法(於該樹之根): node test/tools/sdkTreeDiff/runScenarios.mjs <標籤> <輸出檔.json>
//   該樹之根由 mkTree.mjs 自本套件複製(src、test/tools、node_modules); 檔案相對位置固定, 故相依解析落在該樹自己之 node_modules.
import './recHook.mjs'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../../../src/WExchangeBinance.mjs'
import { blocked, mkFake, startFake, stopFake, r4116, r1021 } from '../binaFakeServer.mjs'


let [label, outFile] = process.argv.slice(2)
if (!label || !outFile) {
    throw new Error('usage: runScenarios.mjs <label> <outfile.json>')
}

//套件之版本與目錄(自解析結果向上找 package.json)
let pkgOf = (spec) => {
    let dir = dirname(fileURLToPath(import.meta.resolve(spec)))
    while (!fs.existsSync(join(dir, 'package.json'))) {
        dir = dirname(dir)
    }
    return { dir, version: JSON.parse(fs.readFileSync(join(dir, 'package.json'), 'utf8')).version }
}
let versions = {
    common: pkgOf('@binance/common').version,
    spot: pkgOf('@binance/spot').version,
    deriv: pkgOf('@binance/derivatives-trading-usds-futures').version,
}
//spot 與 derivatives 是否各自巢狀 common(有則其載入之 common 非根目錄那一份)
let nested = ['@binance/spot', '@binance/derivatives-trading-usds-futures'].map((s) => fs.existsSync(join(pkgOf(s).dir, 'node_modules', '@binance', 'common')))

let opt = { forceTest: true }
let optSetup = { forceTest: true, setLever: true, setCrossMargin: true, setDualSide: true }
let K_BUY = 'POST /api/v3/order'
let K_OCO = 'POST /api/v3/orderList/oco'
let K_OTOCO = 'POST /api/v3/orderList/otoco'
let K_ORDER = 'POST /fapi/v1/order'
let K_ALGO = 'POST /fapi/v1/algoOrder'
let isSl = (p) => p.get('type') === 'STOP_MARKET'
let rej = (status, code, msg) => ({ reply: { status, body: { code, msg } } })
let T0 = '2026-11-01T00:00:00'
let T1 = '2026-11-02T00:00:00'

let S = []
let add = (name, fn) => S.push({ name, fn })

//現貨
add('spot-market-ok', (mk) => webina.opBinaSpotMarket(mk().st, ott, 'sp-1', 10, 0.04, 0.02, opt))
add('spot-market-extra-fields-bigint', (mk) => {
    let fx = mk()
    fx.on(K_BUY, [{ reply: { status: 200, body: '{"symbol":"ETHUSDT","orderId":9007199254740993,"orderListId":-1,"clientOrderId":"sp-2_BUY","transactTime":1797000000000,"price":"0.00000000","origQty":"0.00600000","executedQty":"0.00600000","cummulativeQuoteQty":"18.00000000","status":"FILLED","timeInForce":"GTC","type":"MARKET","side":"BUY","workingTime":1797000000001,"selfTradePreventionMode":"NONE","expiryReason":"NONE","fills":[{"price":"3000.00000000","qty":"0.00600000","commission":"0.00000000","commissionAsset":"BNB","tradeId":9007199254740995}]}' } }])
    return webina.opBinaSpotMarket(fx.st, ott, 'sp-2', 10, 0.04, 0.02, opt)
})
add('spot-market-buy-2010', (mk) => {
    let fx = mk()
    fx.on(K_BUY, [rej(400, -2010, 'Account has insufficient balance for requested action.')])
    return webina.opBinaSpotMarket(fx.st, ott, 'sp-3', 10, 0.04, 0.02, opt)
})
add('spot-market-oco-fail', (mk) => {
    let fx = mk()
    fx.on(K_OCO, [rej(400, -1013, 'Filter failure: PRICE_FILTER')])
    return webina.opBinaSpotMarket(fx.st, ott, 'sp-4', 10, 0.04, 0.02, opt)
})
add('spot-market-buy-reset', (mk) => {
    let fx = mk()
    fx.on(K_BUY, [{ reply: 'reset' }])
    return webina.opBinaSpotMarket(fx.st, ott, 'sp-5', 10, 0.04, 0.02, opt)
})
add('spot-market-buy-500', (mk) => {
    let fx = mk()
    fx.on(K_BUY, [rej(500, -1000, 'Unknown error occurred while processing the request.')])
    return webina.opBinaSpotMarket(fx.st, ott, 'sp-6', 10, 0.04, 0.02, opt)
})
add('spot-limit-ok', (mk) => webina.opBinaSpotLimit(mk().st, ott, 'sp-7', 3000, 10, 0.04, 0.02, opt))
add('spot-limit-otoco-fail', (mk) => {
    let fx = mk()
    fx.on(K_OTOCO, [rej(400, -1013, 'Filter failure: LOT_SIZE')])
    return webina.opBinaSpotLimit(fx.st, ott, 'sp-8', 3000, 10, 0.04, 0.02, opt)
})
add('spot-limit-otoco-429', (mk) => {
    let fx = mk()
    fx.on(K_OTOCO, [rej(429, -1003, 'Too many requests; current limit is 6000 request weight per 1 MINUTE.')])
    return webina.opBinaSpotLimit(fx.st, ott, 'sp-9', 3000, 10, 0.04, 0.02, opt)
})

//合約下單
add('contract-market-long-setup', (mk) => webina.opBinaContractMarket(mk().st, ott, 'long', 'cmp-m1', 22, 0.04, 0.02, optSetup))
add('contract-market-short-nosetup', (mk) => webina.opBinaContractMarket(mk().st, ott, 'short', 'cmp-m2', 22, 0.04, 0.02, opt))
add('contract-market-order-reset-exec', (mk) => {
    let fx = mk()
    fx.on(K_ORDER, [{ exec: true, reply: 'reset' }])
    return webina.opBinaContractMarket(fx.st, ott, 'long', 'cmp-m3', 22, 0.04, 0.02, opt)
})
add('contract-market-order-4116', (mk) => {
    let fx = mk()
    fx.on(K_ORDER, [{ exec: false, reply: r4116 }])
    return webina.opBinaContractMarket(fx.st, ott, 'long', 'cmp-m4', 22, 0.04, 0.02, opt)
})
add('contract-market-markprice-500x3', (mk) => {
    let fx = mk()
    fx.on('GET /fapi/v1/premiumIndex', [rej(500, -1000, 'x'), rej(500, -1000, 'x'), rej(500, -1000, 'x')])
    return webina.opBinaContractMarket(fx.st, ott, 'long', 'cmp-m5', 22, 0.04, 0.02, opt)
})
add('contract-units-ok', (mk) => webina.opBinaContractMarketUnits(mk().st, ott, 'long', 'cmp-u1', 1, 0.04, 0.02, { ...optSetup, maxNotional: 1000 }))
add('contract-entry-ok', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 1
    return webina.opBinaContractMarketEntry(fx.st, 'ETHUSDT', 'SELL', 'LONG', 0.007, { ...opt, clientOrderId: 'cmp-e1' })
})
add('contract-entry-sci-qty', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 1
    return webina.opBinaContractMarketEntry(fx.st, 'ETHUSDT', 'SELL', 'LONG', 0.0000005, { ...opt, clientOrderId: 'cmp-e2' })
})
add('contract-entry-reset-exec', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 1
    fx.on(K_ORDER, [{ exec: true, reply: 'reset' }])
    return webina.opBinaContractMarketEntry(fx.st, 'ETHUSDT', 'SELL', 'LONG', 0.007, { ...opt, clientOrderId: 'cmp-e3' })
})
for (let mode of ['long', 'short']) {
    let pos = mode === 'long' ? 'LONG' : 'SHORT'
    let dir = mode === 'long' ? 1 : -1
    let sl = mode === 'long' ? 2900 : 3100
    let tp = mode === 'long' ? 3100 : 2900
    add(`contract-protect-${mode}-ok`, (mk) => {
        let fx = mk()
        fx.ex.positions[pos] = 0.007 * dir
        return webina.opBinaContractPlaceProtection(fx.st, `cmp-p-${mode}`, mode, '0.007', sl, tp, opt)
    })
    add(`contract-protect-${mode}-sl-reset-noexec`, (mk) => {
        let fx = mk()
        fx.ex.positions[pos] = 0.007 * dir
        fx.on(K_ALGO, isSl, [{ exec: false, reply: 'reset' }])
        return webina.opBinaContractPlaceProtection(fx.st, `cmp-q-${mode}`, mode, '0.007', sl, tp, opt)
    })
}
add('contract-protect-sci-qty', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 0.0000005
    return webina.opBinaContractPlaceProtection(fx.st, 'cmp-p-sci', 'long', '5e-7', 2900, 3100, opt)
})

//合約查詢
add('query-symbol', (mk) => webina.opBinaContractQuerySymbolInfor(mk().st, 'ETHUSDT', opt))
add('query-account', (mk) => webina.opBinaContractQueryAccountInfor(mk().st, opt))
add('query-position', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 0.007
    fx.ex.positions.SHORT = -0.003
    return webina.opBinaContractQueryPositionInfor(fx.st, opt)
})
add('query-orderinfo-entry-algo', (mk) => {
    let fx = mk()
    let o = fx.ex.addOrder({ clientOrderId: 'cmp-q1', status: 'FILLED' })
    let a = fx.ex.addAlgo({ clientAlgoId: 'cmp-q1_SL' })
    return webina.opBinaContractQueryOrderInfo(fx.st, { tdid: 'cmp-q1', idEntry: String(o.orderId), idSl: String(a.algoId) }, opt)
})
add('query-orderinfo-tdid-only', (mk) => {
    let fx = mk()
    fx.ex.addOrder({ clientOrderId: 'cmp-q2', status: 'FILLED' })
    fx.ex.addAlgo({ clientAlgoId: 'cmp-q2_SL' })
    fx.ex.addAlgo({ clientAlgoId: 'cmp-q2_TP', orderType: 'TAKE_PROFIT_MARKET' })
    return webina.opBinaContractQueryOrderInfo(fx.st, { tdid: 'cmp-q2' }, opt)
})
add('query-orderbyclientid-order', (mk) => {
    let fx = mk()
    fx.ex.addOrder({ clientOrderId: 'cmp-q3', status: 'FILLED' })
    return webina.opBinaContractQueryOrderByClientId(fx.st, { clientOrderId: 'cmp-q3' }, opt)
})
add('query-orderbyclientid-algo', (mk) => {
    let fx = mk()
    fx.ex.addAlgo({ clientAlgoId: 'cmp-q4_SL' })
    return webina.opBinaContractQueryOrderByClientId(fx.st, { clientAlgoId: 'cmp-q4_SL' }, opt)
})
add('query-orderbyclientid-missing', (mk) => webina.opBinaContractQueryOrderByClientId(mk().st, { clientOrderId: 'cmp-none' }, opt))

//合約列舉
add('list-orders', (mk) => {
    let fx = mk()
    fx.ex.addOrder({ clientOrderId: 'cmp-l1', status: 'NEW', executedQty: '0' })
    fx.ex.addAlgo({ clientAlgoId: 'cmp-l1_SL' })
    return webina.opBinaContractListOrders(fx.st, opt)
})
add('list-history', (mk) => {
    let fx = mk()
    fx.ex.addOrder({ clientOrderId: 'cmp-h1', status: 'FILLED' })
    fx.ex.addAlgo({ clientAlgoId: 'cmp-h1_SL', algoStatus: 'FINISHED' })
    return webina.opBinaContractListOrdersHistory(fx.st, ott, T0, T1, opt)
})
add('list-trades-null-commissionAsset-bigint', (mk) => {
    let fx = mk()
    fx.on('GET /fapi/v1/userTrades', [{ reply: { status: 200, body: '[{"symbol":"ETHUSDT","id":9007199254740999,"orderId":111,"side":"BUY","price":"3000.00","qty":"0.007","realizedPnl":"0","quoteQty":"21.000","commission":"0.01","commissionAsset":null,"time":1796000000000,"positionSide":"LONG","maker":false,"buyer":true}]' } }])
    return webina.opBinaContractListTradesFilled(fx.st, ott, T0, T1, opt)
})

//合約取消
add('cancel-order-ok', (mk) => {
    let fx = mk()
    let o = fx.ex.addOrder({ clientOrderId: 'cmp-c1', status: 'NEW', executedQty: '0' })
    return webina.opBinaContractCancelOrder(fx.st, String(o.orderId), opt)
})
add('cancel-order-by-cid-2011', (mk) => webina.opBinaContractCancelOrder(mk().st, { clientOrderId: 'cmp-none' }, opt))
add('cancel-order-reset-exec', (mk) => {
    let fx = mk()
    let o = fx.ex.addOrder({ clientOrderId: 'cmp-c2', status: 'NEW', executedQty: '0' })
    fx.on('DELETE /fapi/v1/order', [{ exec: true, reply: 'reset' }])
    return webina.opBinaContractCancelOrder(fx.st, String(o.orderId), opt)
})
add('cancel-algo-ok', (mk) => {
    let fx = mk()
    let a = fx.ex.addAlgo({ clientAlgoId: 'cmp-c3_SL' })
    return webina.opBinaContractCancelAlgoOrder(fx.st, a.algoId, opt)
})
add('cancel-all-order', (mk) => {
    let fx = mk()
    fx.ex.addOrder({ clientOrderId: 'cmp-c4', status: 'NEW', executedQty: '0' })
    return webina.opBinaContractCancelAllOrder(fx.st, opt)
})
add('cancel-all-algo', (mk) => {
    let fx = mk()
    fx.ex.addAlgo({ clientAlgoId: 'cmp-c5_SL' })
    return webina.opBinaContractCancelAllAlgoOrder(fx.st, opt)
})
add('cancel-residual', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 0
    fx.ex.addAlgo({ clientAlgoId: 'cmp-r1_SL', createTime: Date.now() - 60000 })
    fx.ex.addAlgo({ clientAlgoId: 'cmp-r1_TP', orderType: 'TAKE_PROFIT_MARKET', createTime: Date.now() - 60000 })
    return webina.opBinaContractCancelResidualOrders(fx.st, opt)
})

//HTTP 錯誤與異常回應(經由讀取站點)
let ACC = 'GET /fapi/v3/account'
add('get-429', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(429, -1003, 'Too many requests.')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-418-ban', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(418, -1003, 'Way too many requests; IP banned until 1797000000000.')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-401', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(401, -2015, 'Invalid API-key, IP, or permissions for action.')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-403', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(403, 0, 'WAF Limit')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-404', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(404, -1121, 'Invalid symbol.')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-1021', (mk) => {
    let fx = mk()
    fx.on(ACC, [{ reply: r1021 }])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-html-200', (mk) => {
    let fx = mk()
    fx.on(ACC, [{ reply: { status: 200, body: '<html>not json</html>' } }])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-500-then-ok', (mk) => {
    let fx = mk()
    fx.on(ACC, [rej(500, -1000, 'x'), rej(502, -1000, 'x')])
    return webina.opBinaContractQueryAccountInfor(fx.st, opt)
})
add('get-bigint-and-extra-fields', (mk) => {
    let fx = mk()
    fx.on('GET /fapi/v3/positionRisk', [{ reply: { status: 200, body: '[{"symbol":"ETHUSDT","positionSide":"LONG","positionAmt":"0.007","entryPrice":"3000.0","markPrice":"3001.0","unRealizedProfit":"0.007","updateTime":9007199254740993,"extraNew":{"a":1e20}}]' } }])
    return webina.opBinaContractQueryPositionInfor(fx.st, opt)
})

//下單參數於送單前判定(規則 R-ORDERPARAM): 無請求, 固定訊息
add('param-spot-dig-Infinity', (mk) => webina.opBinaSpotMarket(mk({ digSpotQuantity: Infinity }).st, ott, 'sp-p1', 10, 0.04, 0.02, opt))
add('param-spot-limit-dig-0x10', (mk) => webina.opBinaSpotLimit(mk({ digPrice: '0x10' }).st, ott, 'sp-p2', 3000, 10, 0.04, 0.02, opt))
add('param-contract-dig-150', (mk) => webina.opBinaContractMarket(mk({ digContractQuantity: 150 }).st, ott, 'long', 'cmp-pm1', 22, 0.04, 0.02, optSetup))
add('param-contract-uTrade-abc', (mk) => webina.opBinaContractMarket(mk().st, ott, 'long', 'cmp-pm2', 'abc', 0.04, 0.02, optSetup))
add('param-units-qty-0x10', (mk) => webina.opBinaContractMarketUnits(mk().st, ott, 'long', 'cmp-pm3', '0x10', 0.04, 0.02, { ...optSetup, maxNotional: 1000 }))
add('param-protect-bad-qty', (mk) => {
    let fx = mk()
    fx.ex.positions.LONG = 0.007
    return webina.opBinaContractPlaceProtection(fx.st, 'cmp-pp', 'long', 'Infinity', 2900, 3100, opt)
})


//序列化(BigInt、循環、錯誤物件)
let ser = (v) => {
    let seen = new WeakSet()
    let rep = (k, x) => {
        if (typeof x === 'bigint') {
            return `<bigint>${x}`
        }
        if (typeof x === 'object' && x !== null) {
            if (seen.has(x)) {
                return '<cycle>'
            }
            seen.add(x)
            if (x instanceof Error) {
                let o = { name: x.name, message: x.message }
                for (let kk of Object.keys(x)) {
                    if (!['stack', 'request', 'config', 'response', 'cause'].includes(kk)) {
                        o[kk] = x[kk]
                    }
                }
                if (x.cause) {
                    o.cause = { name: x.cause.name, message: x.cause.message, code: x.cause.code }
                }
                if (x.response && typeof x.response === 'object') {
                    o.response = { status: x.response.status, data: x.response.data }
                }
                return o
            }
        }
        if (typeof x === 'number' && !Number.isFinite(x)) {
            return `<num>${x}`
        }
        return x
    }
    return JSON.stringify(v, rep)
}

let main = async () => {
    await startFake()
    let out = { label, versions, nested, nowMs: Date.now(), scenarios: [] }
    for (let sc of S) {
        let sids = []
        let mk = (extra) => {
            let fx = mkFake(extra)
            sids.push(fx.sid)
            return fx
        }
        let i0 = globalThis.__ebRec.length
        let result
        try {
            let v = await sc.fn(mk)
            result = { ok: true, value: ser(v) }
        }
        catch (err) {
            result = { ok: false, error: ser(err) }
        }
        let recs = globalThis.__ebRec.slice(i0).filter((r) => sids.includes(String(r.headers['x-mbx-apikey'] || '').split(':')[1]))
        out.scenarios.push({ name: sc.name, sids, result, recs })
    }
    await stopFake()
    out.blocked = blocked
    fs.writeFileSync(outFile, JSON.stringify(out))
    let nReq = out.scenarios.reduce((a, s) => a + s.recs.length, 0)
    let nOk = out.scenarios.filter((s) => s.result.ok).length
    console.log(`[runScenarios ${label}] versions=${JSON.stringify(versions)} nestedCommon=${JSON.stringify(nested)} scenarios=${out.scenarios.length} (成功${nOk}/拋錯${out.scenarios.length - nOk}) requests=${nReq} blocked=${blocked.length}`)
}

main().then(() => {
    process.exit(0)
}).catch((err) => {
    console.error(err)
    process.exit(1)
})
