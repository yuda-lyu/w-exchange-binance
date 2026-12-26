import assert from 'assert'
import axios from 'axios'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import { DerivativesTradingUsdsFutures } from '@binance/derivatives-trading-usds-futures'
import getBinaClient, { getBinaSpotClient } from '../src/getBinaClient.mjs'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import { BASE, blocked, catchErr, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'
import { bLive } from './tools/binaNetGuard.mjs'


//統一client之fail-closed(bx297 §5.1, P26、P30)與端點路由(T42、T64). 一律本機假伺服器, 假金鑰
describe('getBinaClient fail-closed 與端點路由 (本機假伺服器)', function() {

    before(async () => {
        await startFake()
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    //全部合約操作: 入口皆須fail-closed
    let opsContract = (st, opt, optUnits = { ...opt, maxNotional: 100 }) => [
        ['Market', () => webina.opBinaContractMarket(st, ott, 'long', 'tdid-t64', 22, 0.04, 0.02, opt)],
        ['MarketUnits', () => webina.opBinaContractMarketUnits(st, ott, 'long', 'tdid-t64', 1, 0.04, 0.02, optUnits)],
        ['MarketEntry', () => webina.opBinaContractMarketEntry(st, 'ETHUSDT', 'BUY', 'LONG', 0.007, opt)],
        ['PlaceProtection', () => webina.opBinaContractPlaceProtection(st, 'tdid-t64', 'long', 0.007, 2900, 3100, opt)],
        ['QuerySymbol', () => webina.opBinaContractQuerySymbolInfor(st, 'ETHUSDT', opt)],
        ['QueryAccount', () => webina.opBinaContractQueryAccountInfor(st, opt)],
        ['QueryPosition', () => webina.opBinaContractQueryPositionInfor(st, opt)],
        ['QueryOrderInfo', () => webina.opBinaContractQueryOrderInfo(st, { tdid: 'x' }, opt)],
        ['QueryOrderByClientId', () => webina.opBinaContractQueryOrderByClientId(st, { clientOrderId: 'x' }, opt)],
        ['ListOrders', () => webina.opBinaContractListOrders(st, opt)],
        ['History', () => webina.opBinaContractListOrdersHistory(st, ott, '2026-11-01T00:00:00', '2026-11-02T00:00:00', opt)],
        ['Trades', () => webina.opBinaContractListTradesFilled(st, ott, '2026-11-01T00:00:00', '2026-11-02T00:00:00', opt)],
        ['Cancel', () => webina.opBinaContractCancelOrder(st, '111', opt)],
        ['CancelAlgo', () => webina.opBinaContractCancelAlgoOrder(st, '222', opt)],
        ['CancelAll', () => webina.opBinaContractCancelAllOrder(st, opt)],
        ['CancelAllAlgo', () => webina.opBinaContractCancelAllAlgoOrder(st, opt)],
        ['Residual', () => webina.opBinaContractCancelResidualOrders(st, opt)],
    ]
    let opsSpot = (st, opt) => [
        ['SpotMarket', () => webina.opBinaSpotMarket(st, ott, 'tdid-t64', 10, 0.04, 0.02, opt)],
        ['SpotLimit', () => webina.opBinaSpotLimit(st, ott, 'tdid-t64', 3000, 10, 0.04, 0.02, opt)],
    ]

    let expectRejectNoRequest = async (fx, name, fn, re) => {
        let err = await catchErr(fn())
        assert.match(String(err.message), re, name)
        assert.strictEqual(fx.reqs.length, 0, `${name}: 請求須為0次`)
    }

    it('T64 空basePath: 全部操作入口拋錯, 請求0次(修前回落正式端點)', async () => {
        let fx = mkFake()
        fx.st.binance.basePathTest = ''
        fx.st.binance.basePathSpotTest = ''
        for (let [name, fn] of [...opsContract(fx.st, { forceTest: true }), ...opsSpot(fx.st, { forceTest: true })]) {
            await expectRejectNoRequest(fx, name, fn, /invalid st\.binance\.basePath/)
        }
    })

    it('T64 空金鑰: 全部操作入口拋錯, 請求0次', async () => {
        let fx = mkFake()
        fx.st.binance.apiContractTest = { key: '', secret: 'x' }
        fx.st.binance.apiSpotTest = { key: 'x', secret: '' }
        for (let [name, fn] of [...opsContract(fx.st, { forceTest: true }), ...opsSpot(fx.st, { forceTest: true })]) {
            await expectRejectNoRequest(fx, name, fn, /invalid st\.binance\.api/)
        }
    })

    it('T64 forTest配正式端點: 入口拋錯, 請求0次', async () => {
        for (let url of ['https://fapi.binance.com', 'https://fapi.binance.com/', 'HTTPS://FAPI.BINANCE.COM', 'https://fapi.binance.com.', 'https://fapi1.binance.com']) {
            let fx = mkFake()
            fx.st.binance.basePathTest = url
            for (let [name, fn] of opsContract(fx.st, { forceTest: true })) {
                await expectRejectNoRequest(fx, name, fn, /must not be the production endpoint/)
            }
        }
        for (let url of ['https://api.binance.com', 'https://api1.binance.com', 'https://api.binance.com.']) {
            let fx = mkFake()
            fx.st.binance.basePathSpotTest = url
            for (let [name, fn] of opsSpot(fx.st, { forceTest: true })) {
                await expectRejectNoRequest(fx, name, fn, /must not be the production endpoint/)
            }
        }
    })

    it('T64 全域axios.defaults.baseURL非空: 入口拋錯, 請求0次', async () => {
        let fx = mkFake()
        axios.defaults.baseURL = BASE
        try {
            for (let [name, fn] of [...opsContract(fx.st, { forceTest: true }), ...opsSpot(fx.st, { forceTest: true })]) {
                await expectRejectNoRequest(fx, name, fn, /invalid axios\.defaults\.baseURL/)
            }
        }
        finally {
            delete axios.defaults.baseURL
        }
    })

    it('T64 symbol為空: 使用st.symbol之操作入口拋錯, 請求0次', async () => {
        let fx = mkFake()
        fx.st.symbol = ''
        let names = ['Market', 'MarketUnits', 'PlaceProtection', 'QueryPosition', 'ListOrders', 'CancelAll', 'Residual']
        for (let [name, fn] of opsContract(fx.st, { forceTest: true }).filter(([n]) => names.includes(n))) {
            await expectRejectNoRequest(fx, name, fn, /invalid st\.symbol/)
        }
    })

    it('T64 錯誤訊息不回顯值(V20): 訊息不含金鑰與網址', async () => {
        let fx = mkFake()
        fx.st.binance.apiContractTest = { key: 'SECRET-LOOKING-KEY', secret: '' }
        let err = await catchErr(webina.opBinaContractListOrders(fx.st, { forceTest: true }))
        assert.ok(!err.message.includes('SECRET-LOOKING-KEY'))
        let fx2 = mkFake()
        fx2.st.binance.basePathTest = 'not-a-url-value'
        let err2 = await catchErr(webina.opBinaContractListOrders(fx2.st, { forceTest: true }))
        assert.match(err2.message, /invalid st\.binance\.basePathTest/)
        assert.ok(!err2.message.includes('not-a-url-value'))
    })

    it('§5.1 全域baseURL之檢查看的與SDK用的是同一份axios: 同一實例之baseURL確實蓋過SDK之basePath', async () => {
        let fx = mkFake()
        let client = new DerivativesTradingUsdsFutures({ configurationRestAPI: { apiKey: fx.st.binance.apiContractTest.key, apiSecret: 'x', basePath: 'http://127.0.0.1:9', retries: 0, timeout: 3000 } })
        axios.defaults.baseURL = BASE
        try {
            let r = await client.restAPI.currentAllOpenOrders({ symbol: 'ETHUSDT' })
            assert.deepStrictEqual(await r.data(), [])
        }
        finally {
            delete axios.defaults.baseURL
        }
        assert.strictEqual(fx.count('GET /fapi/v1/openOrders'), 1)
    })

    it('§5.1 client固定設定: timeout 3000、retries 0、每請求新連線不累積閒置連線', () => {
        let fx = mkFake()
        let { client, recvWindow } = getBinaClient(fx.st, getOptReader('test', { forceTest: true }))
        let c = client.restAPI.configuration
        assert.strictEqual(c.retries, 0)
        assert.strictEqual(c.baseOptions.timeout, 3000)
        assert.strictEqual(c.baseOptions.httpsAgent.keepAlive, false)
        assert.strictEqual(recvWindow, 5000)
    })

    it('T42 合約: forTest決定端點與金鑰位置, 實際連到假伺服器之測試端點(不經axios.defaults.baseURL)', async () => {
        let fx = mkFake()
        await webina.opBinaContractListOrders(fx.st, { forceTest: true })
        assert.ok(fx.reqs.length > 0)
        for (let r of fx.reqs) {
            assert.strictEqual(r.keyKind, 'TEST')
        }
        //forTest=false時用正式欄位, 路徑帶prod-must-not-be-used前綴者404, 證明basePath確實生效
        let fx2 = mkFake()
        fx2.st.binance.basePath = BASE
        await webina.opBinaContractListOrders(fx2.st, { forceTest: false })
        for (let r of fx2.reqs) {
            assert.strictEqual(r.keyKind, 'PROD')
        }
    })

    it('T42 現貨: 預設測試端點與測試金鑰, forceTest:false才用正式金鑰', async () => {
        let fx = mkFake({ forTestAll: undefined })
        await webina.opBinaSpotMarket(fx.st, ott, 'tdid-t42', 10, 0.04, 0.02)
        assert.strictEqual(fx.count('POST /api/v3/order'), 1)
        for (let r of fx.reqs) {
            assert.strictEqual(r.keyKind, 'SPOTTEST')
        }
        let fx2 = mkFake()
        fx2.st.binance.basePathSpot = BASE
        await webina.opBinaSpotLimit(fx2.st, ott, 'tdid-t42b', 3000, 10, 0.04, 0.02, { forceTest: false })
        for (let r of fx2.reqs) {
            assert.strictEqual(r.keyKind, 'SPOTPROD')
        }
    })

    it('§5.1 簽章請求一律帶recvWindow=5000', async () => {
        let fx = mkFake()
        await webina.opBinaContractListOrders(fx.st, { forceTest: true })
        await webina.opBinaContractQueryAccountInfor(fx.st, { forceTest: true })
        await webina.opBinaContractQueryPositionInfor(fx.st, { forceTest: true })
        let n = 0
        for (let r of fx.reqs.filter((x) => x.signed)) {
            assert.strictEqual(r.p.recvWindow, '5000', r.key)
            n++
        }
        assert.ok(n >= 4)
    })

    it('測試守門: 未明確啟用連外時, 非本機主機於網路層即被拒(不連外)', async () => {
        if (bLive) {
            return
        }
        let n0 = blocked.length
        let https = await import('https')
        await new Promise((resolve, reject) => {
            try {
                let req = https.get('https://fapi.binance.com/fapi/v1/time', () => reject(new Error('must not connect')))
                req.on('error', resolve)
            }
            catch (err) {
                resolve(err)
            }
        })
        assert.strictEqual(blocked.length, n0 + 1)
        assert.strictEqual(blocked[n0], 'fapi.binance.com')
        blocked.length = n0
    })

    //端點旗標三層(R-FAILCLOSED): 名稱、把值設入st與opt、拋出之訊息
    let flags = [
        ['opt.forceTest', (st, opt, v) => {
            opt.forceTest = v
        }],
        ['st.forTestAll', (st, opt, v) => {
            st.forTestAll = v
        }],
        ['st.binance.forTest', (st, opt, v) => {
            st.binance.forTest = v
        }],
    ]
    let notBool = [['字串true', 'true'], ['字串false', 'false'], ['空字串', ''], ['0', 0], ['1', 1], ['NaN', NaN], ['陣列', []], ['含true之陣列', [true]], ['物件', {}], ['包裝之布林', Object(false)], ['函數', () => true], ['其他字串', 'ECHO-9Q']]

    //兩端點皆指向假伺服器(正式與測試以金鑰分辨), 誤放行時請求會被記到
    let mkBoth = () => {
        let fx = mkFake()
        delete fx.st.forTestAll
        fx.st.binance.basePath = BASE
        fx.st.binance.basePathSpot = BASE
        return fx
    }

    it('T65 端點旗標(opt.forceTest、st.forTestAll、st.binance.forTest)給了而非布林: 全部操作入口拋固定訊息且不回顯值, 請求0次', async () => {
        for (let [flag, set] of flags) {
            for (let [desc, v] of notBool) {
                let fx = mkBoth()
                let opt = {}
                set(fx.st, opt, v)
                for (let [name, fn] of [...opsContract(fx.st, opt), ...opsSpot(fx.st, opt)]) {
                    let err = await catchErr(fn())
                    assert.strictEqual(err.message, `invalid ${flag}: must be a boolean`, `${flag} ${desc} ${name}`)
                }
                assert.strictEqual(fx.reqs.length, 0, `${flag} ${desc}: 請求須為0次`)
            }
        }
    })

    it('T65 較低層無效而較高層有效: 仍拋(不被較高層蓋過), 請求0次; 多層皆無效時依forceTest、forTestAll、forTest之次序報', async () => {
        for (let v of ['false', 0, {}]) {
            for (let hi of [true, false]) {
                for (let [desc, f, msg] of [
                    ['forTestAll無效、forceTest有效', (st, opt) => {
                        opt.forceTest = hi
                        st.forTestAll = v
                    }, 'invalid st.forTestAll: must be a boolean'],
                    ['forTest無效、forceTest有效', (st, opt) => {
                        opt.forceTest = hi
                        st.binance.forTest = v
                    }, 'invalid st.binance.forTest: must be a boolean'],
                    ['forTest無效、forTestAll有效', (st, opt) => {
                        st.forTestAll = hi
                        st.binance.forTest = v
                    }, 'invalid st.binance.forTest: must be a boolean'],
                    ['forTestAll與forTest皆無效', (st, opt) => {
                        opt.forceTest = hi
                        st.forTestAll = v
                        st.binance.forTest = v
                    }, 'invalid st.forTestAll: must be a boolean'],
                    ['三層皆無效', (st, opt) => {
                        opt.forceTest = v
                        st.forTestAll = v
                        st.binance.forTest = v
                    }, 'invalid opt.forceTest: must be a boolean'],
                ]) {
                    let fx = mkBoth()
                    let opt = {}
                    f(fx.st, opt)
                    for (let [name, fn] of [...opsContract(fx.st, opt), ...opsSpot(fx.st, opt)]) {
                        let err = await catchErr(fn())
                        assert.strictEqual(err.message, msg, `${desc} ${String(v)} ${hi} ${name}`)
                    }
                    assert.strictEqual(fx.reqs.length, 0, `${desc}: 請求須為0次`)
                }
            }
        }
    })

    it('T65 端點旗標之讀取即拋錯者: 以同一固定訊息拋(不漏出原錯誤), 請求0次', async () => {
        for (let [flag] of flags) {
            let fx = mkBoth()
            let opt = {}
            let [host, key] = { 'opt.forceTest': [opt, 'forceTest'], 'st.forTestAll': [fx.st, 'forTestAll'], 'st.binance.forTest': [fx.st.binance, 'forTest'] }[flag]
            let get = () => {
                throw new Error('ECHO-9Q')
            }
            Object.defineProperty(host, key, { enumerable: true, get })
            let err = await catchErr(webina.opBinaContractQueryPositionInfor(fx.st, opt))
            assert.strictEqual(err.message, `invalid ${flag}: must be a boolean`)
            assert.strictEqual(fx.reqs.length, 0)
        }
    })

    it('T65 端點旗標未給(缺、undefined、null)才往下一層取, 三層皆未給為測試; 有效布林之優先序為forceTest、forTestAll、forTest(合約與現貨)', () => {
        let ABSENT = Symbol('absent')
        let vs = [ABSENT, undefined, null, true, false]
        let n = 0
        for (let a of vs) {
            for (let b of vs) {
                for (let c of vs) {
                    let fx = mkBoth()
                    let opt = {}
                    let given = [a, b, c]
                    flags.forEach(([, set], i) => {
                        if (given[i] !== ABSENT) {
                            set(fx.st, opt, given[i])
                        }
                    })
                    let first = given.find((v) => v === true || v === false)
                    let exp = first === undefined ? true : first
                    let desc = given.map(String).join(',')
                    let r = getBinaClient(fx.st, getOptReader('test', opt))
                    assert.strictEqual(r.forTest, exp, desc)
                    assert.strictEqual(r.client.restAPI.configuration.apiKey, exp ? fx.st.binance.apiContractTest.key : fx.st.binance.apiContract.key, desc)
                    let rs = getBinaSpotClient(fx.st, getOptReader('test', opt))
                    assert.strictEqual(rs.forTest, exp, `現貨 ${desc}`)
                    assert.strictEqual(rs.client.restAPI.configuration.apiKey, exp ? fx.st.binance.apiSpotTest.key : fx.st.binance.apiSpot.key, `現貨 ${desc}`)
                    n++
                }
            }
        }
        assert.strictEqual(n, 125)
    })

    //opt本身(dspec V4, 2026-12-26裁定): 非一般物件者全部操作入口皆拒
    let MSG_OPT = 'invalid opt: must be a readable object'
    class Opt {
        constructor(v) {
            this.forceTest = v
            this.maxNotional = 100
        }
    }
    let revoked = () => {
        let { proxy, revoke } = Proxy.revocable({ forceTest: true }, {})
        revoke()
        return proxy
    }
    let notPlain = [
        ['字串', () => 'ECHO-9Q'], ['空字串', () => ''], ['數字', () => 5], ['0', () => 0], ['NaN', () => NaN], ['true', () => true], ['false', () => false],
        ['BigInt', () => BigInt(1)], ['Symbol', () => Symbol('ECHO-9Q')], ['空陣列', () => []], ['陣列', () => ['forceTest']], ['含鍵之陣列', () => Object.assign([], { forceTest: true })],
        ['函數', () => () => true], ['含鍵之函數', () => Object.assign(() => true, { forceTest: true })], ['Map', () => new Map([['forceTest', true]])], ['Date', () => new Date()],
        ['類別實例(true)', () => new Opt(true)], ['類別實例(false)', () => new Opt(false)], ['繼承自一般物件', () => Object.create({ forceTest: true, maxNotional: 100 })],
        ['已撤銷之Proxy', revoked],
        ['getPrototypeOf陷阱', () => new Proxy({ forceTest: true }, {
            getPrototypeOf: () => {
                throw new Error('ECHO-9Q')
            },
        })],
    ]

    it('V4 opt給了而非一般物件(陣列、字串、數字、布林、函數、Map、類別實例、已撤銷之Proxy等): 全部操作入口拋固定訊息, 請求0次', async () => {
        let n = 0
        for (let [desc, mk] of notPlain) {
            let fx = mkBoth()
            for (let [name, fn] of [...opsContract(fx.st, mk(), mk()), ...opsSpot(fx.st, mk())]) {
                let err = await catchErr(fn())
                assert.strictEqual(err.message, MSG_OPT, `${desc} ${name}`)
                n++
            }
            assert.strictEqual(fx.reqs.length, 0, `${desc}: 請求須為0次`)
        }
        assert.strictEqual(n, notPlain.length * 19)
    })

    it('V4 opt為undefined、null視為未給(取st之旗標); 原型為null與已凍結之物件照收', async () => {
        for (let [name, exp, mkOpt] of [['undefined', 'TEST', () => undefined], ['null', 'TEST', () => null], ['空物件', 'TEST', () => ({})],
            ['原型為null', 'PROD', () => Object.assign(Object.create(null), { forceTest: false })], ['已凍結', 'PROD', () => Object.freeze({ forceTest: false, other: 1 })]]) {
            for (let run of [(st, opt) => webina.opBinaContractQueryPositionInfor(st, opt), (st, opt) => webina.opBinaContractListOrders(st, opt), (st, opt) => webina.opBinaContractCancelAllOrder(st, opt), (st, opt) => webina.opBinaContractCancelResidualOrders(st, opt)]) {
                let fx = mkBoth()
                fx.st.forTestAll = true
                await run(fx.st, mkOpt())
                assert.ok(fx.reqs.length > 0)
                assert.deepStrictEqual([...new Set(fx.reqs.map((r) => r.keyKind))], [exp], name)
            }
        }
        for (let opt of [undefined, null]) {
            let fx = mkFake()
            await webina.opBinaSpotLimit(fx.st, ott, 'tdid-v4', 3000, 10, 0.04, 0.02, opt)
            assert.deepStrictEqual([...new Set(fx.reqs.map((r) => r.keyKind))], ['SPOTTEST'])
        }
    })

    it('V4 opt只讀自有屬性: 自Object.prototype繼承之forceTest、setLever不採用', async () => {
        let fx = mkBoth()
        let keys = ['forceTest', 'setLever']
        try {
            Object.defineProperty(Object.prototype, 'forceTest', { configurable: true, value: false }) // eslint-disable-line no-extend-native
            Object.defineProperty(Object.prototype, 'setLever', { configurable: true, value: true }) // eslint-disable-line no-extend-native
            await webina.opBinaContractMarket(fx.st, ott, 'long', 'tdid-v4-own', 22, 0.04, 0.02, {})
        }
        finally {
            for (let k of keys) {
                delete Object.prototype[k]
            }
        }
        assert.deepStrictEqual([...new Set(fx.reqs.map((r) => r.keyKind))], ['TEST'])
        assert.strictEqual(fx.count('POST /fapi/v1/leverage'), 0)
    })

    it('V4 opt之每鍵只取一次: 全部操作入口', async () => {
        let vals = { forceTest: true, setLever: false, setCrossMargin: false, setDualSide: false, entryDeadlineMs: 60000, symbolRule: null, maxNotional: 100, maxUnits: 1, rule: null, buffer: null, symbol: 'ETHUSDT', clientOrderId: 'cid-once', onTrace: () => {} }
        let names = [...opsContract({}, {}), ...opsSpot({}, {})].map(([name]) => name)
        assert.strictEqual(names.length, 19)
        let run = async (name) => {
            let fx = mkFake()
            fx.ex.positions.LONG = 0.007
            fx.ex.addAlgo({ clientAlgoId: 'once_SL' })
            let counts = {}
            let opt = {}
            for (let k of Object.keys(vals)) {
                counts[k] = 0
                let get = () => {
                    counts[k]++
                    return vals[k]
                }
                Object.defineProperty(opt, k, { enumerable: true, get })
            }
            let fn = [...opsContract(fx.st, opt, opt), ...opsSpot(fx.st, opt)].find(([n]) => n === name)[1]
            for (let k of Object.keys(vals)) {
                counts[k] = 0 //建立案例清單時之讀取不計
            }
            await fn().catch(() => {}) //成敗不論, 只計讀取次數
            assert.ok(fx.reqs.length > 0, name)
            assert.strictEqual(counts.forceTest, 1, `${name} forceTest`)
            assert.strictEqual(counts.onTrace, name.startsWith('Spot') ? 0 : 1, `${name} onTrace`)
            for (let k of Object.keys(vals)) {
                assert.ok(counts[k] <= 1, `${name} ${k}: ${counts[k]}次`)
            }
        }
        //MarketUnits與Market之tdid相同, 分開跑(並行時為TDID_IN_FLIGHT而無請求)
        await Promise.all(names.filter((name) => name !== 'MarketUnits').map(run))
        await run('MarketUnits')
    })

    it('V4 CancelResidual之各子操作沿用入口讀得之端點與回調: opt之值於執行中改變亦不影響', async () => {
        let fx = mkBoth()
        fx.ex.positions.LONG = 0
        fx.ex.addAlgo({ clientAlgoId: 'v4res_SL' })
        fx.ex.addOrder({ clientOrderId: 'v4res_TP', type: 'TAKE_PROFIT', side: 'SELL', status: 'NEW', executedQty: '0', time: Date.now() - 60000 })
        let events = []
        let opt = { forceTest: true, onTrace: (e) => events.push(e) }
        let p = webina.opBinaContractCancelResidualOrders(fx.st, opt)
        opt.forceTest = false
        opt.onTrace = () => {
            throw new Error('must not be called')
        }
        let r = await p
        assert.strictEqual(r.cancelled.length, 2)
        assert.deepStrictEqual([...new Set(fx.reqs.map((x) => x.keyKind))], ['TEST'])
        let evs = JSON.stringify(events)
        assert.ok(evs.includes('residualDecision') && evs.includes('cancelSend'), '子操作之事件亦經原回調')
    })

    it('V4 opt之鍵讀取即拋錯: 決定行為之鍵以該鍵之固定訊息拋(不漏出原錯誤), 請求0次; onTrace視為未給', async () => {
        let thr = (key, base) => {
            let o = { ...base }
            let get = () => {
                throw new Error('ECHO-9Q')
            }
            Object.defineProperty(o, key, { enumerable: true, get })
            return o
        }
        let mk = (st, opt) => Object.fromEntries([...opsContract(st, {}, opt), ...opsSpot(st, opt)])
        let mkC = (st, opt) => Object.fromEntries(opsContract(st, opt, {}))
        let M = {
            setLever: 'a boolean',
            setCrossMargin: 'a boolean',
            setDualSide: 'a boolean',
            entryDeadlineMs: 'a number greater than 0 and at most 2147483647',
            symbolRule: 'an object',
            maxNotional: 'a positive number',
            maxUnits: 'a positive integer',
            rule: 'an object',
            buffer: 'a number from 0 to 1',
            symbol: 'a non-empty string',
            clientOrderId: 'a string of 1 to 36 characters from A-Z a-z 0-9 . : / _ -',
        }
        let base = { forceTest: true, maxNotional: 100 }
        for (let [key, names] of [
            ...['setLever', 'setCrossMargin', 'setDualSide', 'entryDeadlineMs'].map((k) => [k, ['Market', 'MarketUnits']]),
            ['symbolRule', ['Market', 'MarketUnits', 'SpotMarket', 'SpotLimit']],
            ...['maxNotional', 'maxUnits', 'rule', 'buffer'].map((k) => [k, ['MarketUnits']]),
            ['symbol', ['QueryOrderByClientId']],
            ['clientOrderId', ['MarketEntry']],
        ]) {
            for (let name of names) {
                let fx = mkBoth()
                let o = thr(key, base)
                let fn = ['MarketUnits', 'SpotMarket', 'SpotLimit'].includes(name) ? mk(fx.st, o)[name] : mkC(fx.st, o)[name]
                let err = await catchErr(fn())
                assert.strictEqual(err.message, `invalid opt.${key}: must be ${M[key]}`, `${name} ${key}`)
                assert.strictEqual(fx.reqs.length, 0, `${name} ${key}: 請求須為0次`)
            }
        }
        let fx = mkFake()
        await webina.opBinaContractListOrders(fx.st, thr('onTrace', base))
        await webina.opBinaContractCancelResidualOrders(fx.st, thr('onTrace', base))
        assert.ok(fx.reqs.length > 0)
    })

})
