import assert from 'assert'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
//新匯出以命名空間取得: 修前版無此匯出時以TypeError(紅)呈現, 不使整檔載入失敗
import * as cop from '../src/checkOrderParams.mjs'
import * as ccu from '../src/calcContractUnitsQuantity.mjs'
import { blocked, catchErr, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'
import { stepFloor, stepProtect, stepRound, belowNotional } from './tools/decOracle.mjs'


//opt.symbolRule 注入交易規則 { tickSize, stepSize, minNotional } 與取位為0即拒(排程第1111項; R-ORDERPARAM-08, 見sgud/rule/rulebook_input.md):
//  給了時, 送出之數量依stepSize之整數倍向下截、送出之價格(限價、止盈止損價)依tickSize之整數倍四捨五入(全程十進位, 不經浮點); minNotional給了時數量 × 價格不足即拒;
//  給了而無效即於任何請求之前以固定訊息拒; 數量或價格取位後為0者, 於送出任何下單請求之前拒(現貨市價於買入之後歸BUY_UNPROTECTABLE)
describe('opt.symbolRule 與取位為0即拒 (本機假伺服器)', function() {
    this.timeout(180000)

    before(async () => {
        await startFake()
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    let K_BUY = 'POST /api/v3/order'
    let K_OCO = 'POST /api/v3/orderList/oco'
    let K_OTOCO = 'POST /api/v3/orderList/otoco'
    let K_ORDER = 'POST /fapi/v1/order'
    let K_ALGO = 'POST /fapi/v1/algoOrder'
    let isSl = (p) => p.get('type') === 'STOP_MARKET'
    let isTp = (p) => p.get('type') === 'TAKE_PROFIT_MARKET'
    let nTdid = 0
    let newTdid = () => `td-sr-${Date.now()}-${++nTdid}`

    //mulberry32, 固定種子之亂數
    let mkRng = (seed) => {
        let a = seed >>> 0
        return () => {
            a = (a + 0x6D2B79F5) >>> 0
            let t = a
            t = Math.imul(t ^ (t >>> 15), t | 1)
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
    }

    //現貨市價之買入回應
    let buyReply = (body) => ({ reply: ({ p }) => ({ status: 200, body: { orderId: 1, clientOrderId: p.get('newClientOrderId'), status: 'FILLED', ...body } }) })

    //四個入口(依序: 現貨限價、現貨市價、合約依金額、合約依單位數), 參數取各入口之有效值; o為opt之補充
    let call = {
        spotLimit: (fx, o = {}, a = {}) => webina.opBinaSpotLimit(fx.st, ott, 'sp-sr', a.price ?? 100, a.uTrade ?? 100, a.rtp ?? 0.04, a.rsl ?? 0.02, { forceTest: true, ...o }),
        spotMarket: (fx, o = {}, a = {}) => webina.opBinaSpotMarket(fx.st, ott, 'sp-sr', a.uTrade ?? 10, a.rtp ?? 0.04, a.rsl ?? 0.02, { forceTest: true, ...o }),
        market: (fx, o = {}, a = {}) => webina.opBinaContractMarket(fx.st, ott, a.mode ?? 'long', newTdid(), a.uTrade ?? 100, a.rtp ?? 0.04, a.rsl ?? 0.02, { forceTest: true, ...o }),
        units: (fx, o = {}, a = {}) => webina.opBinaContractMarketUnits(fx.st, ott, a.mode ?? 'long', newTdid(), a.units ?? 1, a.rtp ?? 0.04, a.rsl ?? 0.02, { forceTest: true, maxNotional: 100000, ...o }),
    }
    let ENTRIES = Object.keys(call)

    //合約之門檻類設定(st.uTrade、st.notional、st.quantityLow)清為未設('' 為本套件既有之未設定), 只測交易規則
    let NOTHR = { uTrade: '', notional: '', quantityLow: '' }

    //四個入口之全部請求數(送單前之拒須為0)
    let nReq = (fx) => fx.reqs.length

    //固定訊息之無效symbolRule: [輸入, 訊息]
    let revoked = () => {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        return proxy
    }
    let M_OBJ = 'invalid opt.symbolRule: must be an object'
    let M_TICK = 'invalid opt.symbolRule.tickSize: must be a positive number'
    let M_STEP = 'invalid opt.symbolRule.stepSize: must be a positive number'
    let M_MINN = 'invalid opt.symbolRule.minNotional: must be a non-negative number'
    let BAD = [
        [5, M_OBJ],
        ['SECRET-ABC', M_OBJ],
        [true, M_OBJ],
        ['', M_OBJ],
        [0, M_OBJ],
        [[], M_OBJ],
        [() => 1, M_OBJ],
        [revoked(), M_OBJ],
        [{}, M_TICK],
        [{ stepSize: '0.1' }, M_TICK],
        [{ tickSize: '0.01' }, M_STEP],
        [{ tickSize: 0, stepSize: '0.1' }, M_TICK],
        [{ tickSize: '-0.01', stepSize: '0.1' }, M_TICK],
        [{ tickSize: '0x10', stepSize: '0.1' }, M_TICK],
        [{ tickSize: '0.01', stepSize: 'SECRET-STEP' }, M_STEP],
        [{ tickSize: '0.01', stepSize: Infinity }, M_STEP],
        [{ tickSize: '0.01', stepSize: '0.1', minNotional: -1 }, M_MINN],
        [{ tickSize: '0.01', stepSize: '0.1', minNotional: 'SECRET-MIN' }, M_MINN],
        [{ tickSize: '0.01', stepSize: '0.1', minNotional: '' }, M_MINN],
    ]

    describe('無效之symbolRule: 任何請求之前以固定訊息拒(四個入口)', () => {

        it('各無效形於四個入口皆拒: 訊息固定、不回顯值、請求數為0', async () => {
            for (let name of ENTRIES) {
                for (let [v, msg] of BAD) {
                    let fx = mkFake(NOTHR)
                    let err = await catchErr(call[name](fx, { symbolRule: v }))
                    assert.ok(err.message === msg, `${name}: 訊息應為 ${msg}, 得 ${String(err.message).slice(0, 80)}`)
                    assert.ok(!/SECRET/.test(err.message), `${name}: 訊息不得回顯值`)
                    assert.strictEqual(nReq(fx), 0, `${name}: 請求數`)
                }
            }
        })

        it('未給(undefined、null)等同未設: 行為與不帶symbolRule相同(位數仍決定送出之內容)', async () => {
            for (let v of [undefined, null]) {
                let fx = mkFake()
                await call.spotLimit(fx, { symbolRule: v })
                let p = fx.reqsOf(K_OTOCO)[0].p
                assert.deepStrictEqual([p.workingPrice, p.workingQuantity], ['100.00', '1.0000'], `symbolRule ${v}`)
            }
        })

    })

    describe('位數設定(st.digXxx)與symbolRule', () => {

        it('給了symbolRule時位數可不給(undefined、null、\'\'); 給了而無效仍於任何請求之前拒(同未給symbolRule之訊息); 有效之位數不決定送出之內容', async () => {
            let rule = { tickSize: '0.25', stepSize: '0.5' }
            let sent = []
            for (let dg of [{ digPrice: undefined, digSpotQuantity: undefined }, { digPrice: null, digSpotQuantity: '' }, { digPrice: 0, digSpotQuantity: 0 }, { digPrice: 2, digSpotQuantity: 4 }, { digPrice: 8, digSpotQuantity: 8 }]) {
                let fx = mkFake(dg)
                await call.spotLimit(fx, { symbolRule: rule }, { price: '100.3' })
                let p = fx.reqsOf(K_OTOCO)[0].p
                sent.push([p.workingPrice, p.workingQuantity, p.pendingQuantity, p.pendingAbovePrice, p.pendingBelowPrice])
            }
            assert.deepStrictEqual(sent[0], ['100.25', '0.5', '0.5', '104.25', '98.25'], '位數未給')
            for (let i = 1; i < sent.length; i++) {
                assert.deepStrictEqual(sent[i], sent[0], `位數組 ${i}`)
            }
            //給了而無效: 現貨(兩個位數)、合約(兩個位數)
            for (let [name, bad] of [['spotLimit', { digPrice: 101 }], ['spotLimit', { digSpotQuantity: '3.5' }], ['spotMarket', { digPrice: 'abc' }], ['spotMarket', { digSpotQuantity: -1 }], ['market', { digPrice: 101 }], ['market', { digContractQuantity: 'x' }], ['units', { digPrice: 101 }]]) {
                let fx = mkFake({ ...NOTHR, ...bad })
                let err = await catchErr(call[name](fx, { symbolRule: rule }))
                let field = Object.keys(bad)[0]
                assert.strictEqual(err.message, `invalid st.${field}: must be an integer from 0 to 100`, `${name} ${field}`)
                assert.strictEqual(nReq(fx), 0, `${name} ${field}: 請求數`)
            }
            //未給symbolRule: 位數未給仍拒(必填, 同修前)
            let fx0 = mkFake({ digPrice: undefined })
            let err0 = await catchErr(call.spotLimit(fx0))
            assert.strictEqual(err0.message, 'invalid st.digPrice: must be an integer from 0 to 100')
            assert.strictEqual(nReq(fx0), 0)
        })

    })

    describe('現貨限價 opBinaSpotLimit', () => {

        it('步長倍數: 非10冪之tickSize、stepSize(0.25、0.5、5、0.05、1、0.1、0.00001)隨機60組對獨立oracle(送出之價格、數量、止盈止損價與回傳); 取位為0者拒且0次請求', async () => {
            let rnd = mkRng(1111)
            let TICKS = ['0.01', '0.25', '0.5', '5', '0.00001', '1', '0.05']
            let STEPS = ['0.001', '0.5', '0.25', '5', '0.00001', '1', '0.1']
            let n = { ok: 0, price0: 0, qty0: 0 }
            for (let i = 0; i < 60; i++) {
                let tick = TICKS[Math.floor(rnd() * TICKS.length)]
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                let price = (10 ** (rnd() * 4.5 - 2)).toFixed(5)
                let uTrade = (10 ** (rnd() * 3 + 0.8)).toFixed(2)
                let rtp = (0.001 + rnd() * 0.2).toFixed(3)
                let rsl = (0.001 + rnd() * 0.14).toFixed(3)
                let tag = `price ${price} uTrade ${uTrade} tick ${tick} step ${step} rtp ${rtp} rsl ${rsl}`
                let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
                let ep = stepRound(price, tick)
                if (ep.k === 0n) {
                    n.price0++
                    let err = await catchErr(call.spotLimit(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { price, uTrade, rtp, rsl }))
                    assert.strictEqual(err.message, 'invalid price: must be a positive number after rounding to opt.symbolRule.tickSize', tag)
                    assert.strictEqual(nReq(fx), 0, `${tag}: 請求數`)
                    continue
                }
                let eq = stepFloor(uTrade, ep.str, step)
                if (eq.k === 0n) {
                    n.qty0++
                    let err = await catchErr(call.spotLimit(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { price, uTrade, rtp, rsl }))
                    assert.strictEqual(err.message, 'invalid quantity: must be greater than 0 after truncating to opt.symbolRule.stepSize', tag)
                    assert.strictEqual(nReq(fx), 0, `${tag}: 請求數`)
                    continue
                }
                n.ok++
                let etp = stepProtect(rtp, 1, ep.str, '1', tick).str
                let esl = stepProtect(rsl, -1, ep.str, '1', tick).str
                let r = await call.spotLimit(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { price, uTrade, rtp, rsl })
                let p = fx.reqsOf(K_OTOCO)[0].p
                assert.deepStrictEqual([p.workingPrice, p.workingQuantity, p.pendingQuantity, p.pendingAbovePrice, p.pendingAboveStopPrice, p.pendingBelowPrice, p.pendingBelowStopPrice], [ep.str, eq.str, eq.str, etp, etp, esl, esl], tag)
                assert.deepStrictEqual([r.priceStart, r.quantity, r.priceTakeProfit, r.priceStopLoss], [ep.str, eq.str, etp, esl], `${tag}: 回傳`)
                assert.strictEqual(nReq(fx), 1, `${tag}: 只送一筆OTOCO`)
            }
            //前提: 三類各有案
            assert.ok(n.ok >= 20 && n.price0 >= 3 && n.qty0 >= 3, `前提: ${JSON.stringify(n)}`)
        })

        it('固定案(非10冪): 價格 100.3 取 tick 0.25 ⇒ 100.25(401.2 步); 數量 100 ÷ 100.25 = 0.9975 取 step 0.5 ⇒ 0.5; 止盈 104.26(417.04 步)⇒ 104.25、止損 98.245(392.98 步)⇒ 98.25; tick 5 與 step 5', async () => {
            let fx = mkFake()
            let r = await call.spotLimit(fx, { symbolRule: { tickSize: '0.25', stepSize: '0.5' } }, { price: '100.3', uTrade: 100 })
            let p = fx.reqsOf(K_OTOCO)[0].p
            assert.deepStrictEqual([p.workingPrice, p.workingQuantity, p.pendingAbovePrice, p.pendingBelowPrice, r.quantity], ['100.25', '0.5', '104.25', '98.25', '0.5'])
            //tick 5、step 5: 價格 1003 ⇒ 1005(201 步 × 5; 200.6 進位), 數量 6000 ÷ 1005 = 5.97 ⇒ 5(步長5之1個倍數), 止盈 1003 × ... 以oracle核
            let fx2 = mkFake()
            await call.spotLimit(fx2, { symbolRule: { tickSize: 5, stepSize: 5 } }, { price: 1003, uTrade: 6000, rtp: 0.05, rsl: 0.01 })
            let p2 = fx2.reqsOf(K_OTOCO)[0].p
            let ep = stepRound('1003', '5').str
            assert.deepStrictEqual([p2.workingPrice, p2.workingQuantity, p2.pendingAbovePrice, p2.pendingBelowPrice], [ep, stepFloor('6000', ep, '5').str, stepProtect('0.05', 1, ep, '1', '5').str, stepProtect('0.01', -1, ep, '1', '5').str])
            assert.strictEqual(ep, '1005')
            assert.strictEqual(p2.workingQuantity, '5')
        })

        it('minNotional(數量 × 限價): 恰等於不拒、差一個最小單位拒、差一個步長拒; 拒為0次請求', async () => {
            //限價 10.01(tick 0.01)、step 0.1、uTrade 6.00 ⇒ 數量 0.5(0.5994 取 5 步)、名義 5.005
            let a = { price: '10.01', uTrade: '6.00' }
            let rule = (mn) => ({ tickSize: '0.01', stepSize: '0.1', minNotional: mn })
            assert.ok(!belowNotional('5.005', '0.5', '10.01') && belowNotional('5.005000001', '0.5', '10.01'), 'oracle')
            let fx = mkFake()
            await call.spotLimit(fx, { symbolRule: rule('5.005') }, a)
            assert.strictEqual(fx.reqsOf(K_OTOCO)[0].p.workingQuantity, '0.5', '恰等於 ⇒ 照送')
            for (let [mn, ok, tag] of [['5.005000001', false, '多1e-9'], ['5.00500001', false, '多1e-8'], ['4.004', true, '少一個步長之名義(0.4 × 10.01)'], ['6.006', false, '多一個步長之名義(0.6 × 10.01)'], ['0', true, '0'], [0, true, '數字0'], [undefined, true, '未給'], [null, true, 'null']]) {
                let f = mkFake()
                if (ok) {
                    await call.spotLimit(f, { symbolRule: rule(mn) }, a)
                    assert.strictEqual(f.count(K_OTOCO), 1, tag)
                }
                else {
                    let err = await catchErr(call.spotLimit(f, { symbolRule: rule(mn) }, a))
                    assert.strictEqual(err.message, 'invalid quantity: price times quantity must not be less than opt.symbolRule.minNotional', tag)
                    assert.strictEqual(nReq(f), 0, `${tag}: 請求數`)
                }
            }
        })

        it('未給symbolRule時取位為0之數量即拒(修前送出數量0.00之OTOCO): uTrade 6、限價 10000、digSpotQuantity 2; 恰為一個步長(0.01)者照送', async () => {
            let fx = mkFake({ digPrice: 2, digSpotQuantity: 2 })
            let err = await catchErr(call.spotLimit(fx, {}, { price: 10000, uTrade: 6 }))
            assert.strictEqual(err.message, 'invalid quantity: must be greater than 0 after truncating to st.digSpotQuantity decimals')
            assert.strictEqual(nReq(fx), 0)
            //6 ÷ 600 = 0.01(恰一個步長)
            let fx2 = mkFake({ digPrice: 2, digSpotQuantity: 2 })
            await call.spotLimit(fx2, {}, { price: 600, uTrade: 6 })
            assert.strictEqual(fx2.reqsOf(K_OTOCO)[0].p.workingQuantity, '0.01')
        })

        it('限價取位為0 ⇒ 拒(位數寫法之訊息不變; symbolRule寫法之訊息為opt.symbolRule.tickSize); 限價恰為半個跳動者進位為1個跳動而照送', async () => {
            let fx = mkFake({ digPrice: 2 })
            let err = await catchErr(call.spotLimit(fx, {}, { price: 0.004 }))
            assert.strictEqual(err.message, 'invalid price: must be a positive number after rounding to st.digPrice decimals')
            let fx2 = mkFake()
            let err2 = await catchErr(call.spotLimit(fx2, { symbolRule: { tickSize: '0.5', stepSize: '0.001' } }, { price: '0.2499999' }))
            assert.strictEqual(err2.message, 'invalid price: must be a positive number after rounding to opt.symbolRule.tickSize')
            assert.strictEqual(nReq(fx) + nReq(fx2), 0)
            let fx3 = mkFake()
            await call.spotLimit(fx3, { symbolRule: { tickSize: '0.5', stepSize: '0.001' } }, { price: '0.25', uTrade: 6 })
            assert.strictEqual(fx3.reqsOf(K_OTOCO)[0].p.workingPrice, '0.5')
        })

        it('止盈止損價恆大於0(故限價取位之拒已涵蓋, SpotLimit不另判止盈止損價): 限價 ≥ 一個跳動時 (1 - r) × 限價 ≥ 0.85 個跳動, 四捨五入後 ≥ 1 個跳動; 對隨機3000組(oracle與被測物皆非0)', () => {
            let rnd = mkRng(2024)
            for (let i = 0; i < 3000; i++) {
                let tick = ['0.01', '0.25', '0.5', '5', '0.00001', '1', '0.05'][Math.floor(rnd() * 7)]
                let k = 1 + Math.floor(rnd() * 20)
                let price = stepRound(String(k * Number(tick)), tick).str
                let rsl = (0.001 + rnd() * 0.149).toFixed(3)
                let rtp = (0.001 + rnd() * 0.249).toFixed(3)
                assert.ok(stepProtect(rsl, -1, price, '1', tick).k >= 1n, `止損 price ${price} tick ${tick} r ${rsl}`)
                assert.ok(stepProtect(rtp, 1, price, '1', tick).k >= 1n, `止盈 price ${price} tick ${tick} r ${rtp}`)
                let step = cop.readSymbolRule({ tickSize: tick, stepSize: tick }).tick
                assert.ok(!cop.decIsZero(cop.calcProtectPriceStep(rsl, -1, price, 1, step)), `被測物 止損 price ${price} tick ${tick} r ${rsl}`)
            }
        })

    })

    describe('現貨市價 opBinaSpotMarket', () => {

        it('步長倍數: 成交量取step、止盈止損價取tick(成交金額 ÷ 成交量為均價), 隨機50組對獨立oracle; 任一為0者 ⇒ BUY_UNPROTECTABLE且不掛OCO', async () => {
            let rnd = mkRng(2222)
            let TICKS = ['0.01', '0.25', '0.5', '5', '0.00001', '1', '0.05']
            let STEPS = ['0.001', '0.5', '0.25', '5', '0.00001', '1', '0.1']
            let n = { ok: 0, zero: 0 }
            for (let i = 0; i < 50; i++) {
                let tick = TICKS[Math.floor(rnd() * TICKS.length)]
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                let q = (10 ** (rnd() * 3 - 1)).toFixed(8)
                let cqq = (10 ** (rnd() * 4 - 0.5)).toFixed(8)
                let rtp = (0.001 + rnd() * 0.2).toFixed(3)
                let rsl = (0.001 + rnd() * 0.14).toFixed(3)
                let tag = `q ${q} cqq ${cqq} tick ${tick} step ${step} rtp ${rtp} rsl ${rsl}`
                let eq = stepFloor(q, '1', step)
                let etp = stepProtect(rtp, 1, cqq, q, tick)
                let esl = stepProtect(rsl, -1, cqq, q, tick)
                let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
                fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: cqq })])
                if (eq.k === 0n || etp.k === 0n || esl.k === 0n) {
                    n.zero++
                    let err = await catchErr(call.spotMarket(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { rtp, rsl }))
                    assert.deepStrictEqual([err.outcome, err.execState, fx.count(K_BUY), fx.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 1, 0], tag)
                    continue
                }
                n.ok++
                let r = await call.spotMarket(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { rtp, rsl })
                let p = fx.reqsOf(K_OCO)[0].p
                assert.deepStrictEqual([p.quantity, p.abovePrice, p.aboveStopPrice, p.belowStopPrice], [eq.str, etp.str, etp.str, esl.str], tag)
                assert.deepStrictEqual([r.quantity, r.priceTakeProfit, r.priceStopLoss], [eq.str, etp.str, esl.str], `${tag}: 回傳`)
            }
            assert.ok(n.ok >= 15 && n.zero >= 5, `前提: ${JSON.stringify(n)}`)
        })

        it('買入前: uTrade 小於 minNotional ⇒ 拒且0次請求; 恰等於照買; minNotional不判OCO之名義(買入後只判數量與價格取位)', async () => {
            let rule = (mn) => ({ tickSize: '0.01', stepSize: '0.001', minNotional: mn })
            let fx = mkFake()
            let err = await catchErr(call.spotMarket(fx, { symbolRule: rule('6.01') }, { uTrade: 6 }))
            assert.strictEqual(err.message, 'invalid uTrade: must not be less than opt.symbolRule.minNotional')
            assert.strictEqual(nReq(fx), 0)
            let fx2 = mkFake()
            await call.spotMarket(fx2, { symbolRule: rule('6') }, { uTrade: 6 })
            assert.strictEqual(fx2.count(K_BUY), 1)
            assert.strictEqual(fx2.count(K_OCO), 1)
            //買入後之名義(數量 × 均價 = 約 17.99 < 100)不另判: 照掛OCO
            let fx3 = mkFake()
            fx3.on(K_BUY, [buyReply({ executedQty: '0.006', cummulativeQuoteQty: '18.00000000' })])
            await call.spotMarket(fx3, { symbolRule: rule('6') }, { uTrade: 6 })
            assert.strictEqual(fx3.count(K_OCO), 1)
        })

        it('未給symbolRule時止盈止損價取位為0 ⇒ BUY_UNPROTECTABLE、不掛OCO(修前照掛價格0.00之OCO); 止損價為0而止盈價不為0、與止盈止損價皆為0皆然; 恰進位為1個跳動者照掛', async () => {
            //成交金額 0.0098、成交量 2: 均價 0.0049; 止盈(r 0.04) 0.005096 ⇒ 0.01, 止損(r 0.02) 0.004802 ⇒ 0.00
            let cases = [
                ['0.00980000', '2.00000000', 0.04, 0.02, '止損價為0(止盈 0.005096 ⇒ 0.01)'],
                ['0.00800000', '2.00000000', 0.04, 0.02, '止盈止損價皆為0'],
                ['0.01000000', '2.00000000', 0.04, 0.02, '均價 0.005: 止盈 0.0052 ⇒ 0.01、止損 0.0049 ⇒ 0.00'],
            ]
            for (let [cqq, q, rtp, rsl, tag] of cases) {
                let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
                fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: cqq })])
                //前提: 以oracle確認止盈或止損價取位後為0
                assert.ok(stepProtect(String(rtp), 1, cqq, q, '0.01').k === 0n || stepProtect(String(rsl), -1, cqq, q, '0.01').k === 0n, `前提 ${tag}`)
                let err = await catchErr(call.spotMarket(fx, {}, { rtp, rsl }))
                assert.deepStrictEqual([err.outcome, err.execState, fx.count(K_BUY), fx.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 1, 0], tag)
                assert.strictEqual(err.state.buy.executedQty, q, `${tag}: 買入資訊可辨識`)
            }
            //恰進位為1個跳動: 均價 0.0052 ⇒ 止損 0.98 × 0.0052 = 0.005096 ⇒ 0.01、止盈 0.005408 ⇒ 0.01, 照掛
            let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
            fx.on(K_BUY, [buyReply({ executedQty: '2.00000000', cummulativeQuoteQty: '0.01040000' })])
            let r = await call.spotMarket(fx, {}, { rtp: 0.04, rsl: 0.02 })
            assert.deepStrictEqual([fx.reqsOf(K_OCO)[0].p.belowStopPrice, r.priceStopLoss], ['0.01', '0.01'])
        })

        it('均價之浮點值下溢為0者(守衛「均價須大於0」) ⇒ BUY_UNPROTECTABLE、不掛OCO, 即使十進位取位(極小之tickSize)之止盈止損價不為0', async () => {
            //成交金額 2.4e-300、成交量 1e+24: 均價 2.4e-324 之浮點值為0(小於最小非正規數之一半); tickSize 3e-324 之浮點值為最小非正規數(有效數字),
            //此時止盈止損價之十進位取位皆為 1 個跳動(不為0), 唯一之攔阻為均價之浮點守衛
            assert.ok(Number('2.4e-300') > 0 && Number('2.4e-300') / Number('1e+24') === 0, '前提: 均價之浮點值為0')
            assert.ok(Number('3e-324') > 0, '前提: tickSize之浮點值非0(為有效數字)')
            let etp = stepProtect('0.04', 1, '2.4e-300', '1e+24', '3e-324')
            let esl = stepProtect('0.02', -1, '2.4e-300', '1e+24', '3e-324')
            assert.ok(etp.k > 0n && esl.k > 0n, '前提: 十進位取位之止盈止損價不為0')
            let fx = mkFake()
            fx.on(K_BUY, [buyReply({ executedQty: '1e+24', cummulativeQuoteQty: '2.4e-300' })])
            let err = await catchErr(call.spotMarket(fx, { symbolRule: { tickSize: '3e-324', stepSize: '1' } }))
            assert.deepStrictEqual([err.outcome, err.execState, fx.count(K_BUY), fx.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 1, 0])
        })

        it('成交量依stepSize截位後為0 ⇒ BUY_UNPROTECTABLE(位數寫法之同一判定不變)', async () => {
            let fx = mkFake()
            fx.on(K_BUY, [buyReply({ executedQty: '0.3', cummulativeQuoteQty: '6.00000000' })])
            let err = await catchErr(call.spotMarket(fx, { symbolRule: { tickSize: '0.01', stepSize: '0.5' } }))
            assert.deepStrictEqual([err.outcome, err.execState, fx.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 0])
        })

    })

    describe('合約市價 opBinaContractMarket', () => {

        it('步長倍數: 進場數量取step、止盈止損價取tick(標記價), 隨機24組對獨立oracle; 數量為0 ⇒ NOT_ENTERED(quantityInvalid); 止盈止損價為0 ⇒ NOT_ENTERED(protectPriceInvalid); 兩類皆於進場單之前, 0筆POST', async () => {
            let rnd = mkRng(3333)
            let TICKS = ['0.01', '0.25', '0.5', '5', '0.0001', '1']
            let STEPS = ['0.001', '0.5', '0.25', '5', '0.01', '1']
            let n = { ok: 0, qty0: 0, price0: 0 }
            for (let i = 0; i < 24; i++) {
                let tick = TICKS[Math.floor(rnd() * TICKS.length)]
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                let mark = (10 ** (rnd() * 4 - 1.2)).toFixed(4)
                let uTrade = (10 ** (rnd() * 3 + 0.5)).toFixed(2)
                let mode = rnd() < 0.5 ? 'long' : 'short'
                let idir = mode === 'long' ? 1 : -1
                let rtp = (0.001 + rnd() * 0.2).toFixed(3)
                let rsl = (0.001 + rnd() * 0.14).toFixed(3)
                let tag = `${mode} mark ${mark} uTrade ${uTrade} tick ${tick} step ${step} rtp ${rtp} rsl ${rsl}`
                let eq = stepFloor(uTrade, mark, step)
                let etp = stepProtect(rtp, idir, mark, '1', tick)
                let esl = stepProtect(rsl, -idir, mark, '1', tick)
                let fx = mkFake(NOTHR)
                fx.ex.markPrice = mark
                let bad = eq.k === 0n ? 'quantityInvalid' : (etp.k === 0n || esl.k === 0n ? 'protectPriceInvalid' : null)
                if (bad !== null) {
                    n[bad === 'quantityInvalid' ? 'qty0' : 'price0']++
                    let err = await catchErr(call.market(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { mode, uTrade, rtp, rsl }))
                    assert.deepStrictEqual([err.outcome, err.execState, err.state.stage, err.state.entry.reason], ['NOT_ENTERED', 'notExecuted', 'mark', bad], tag)
                    assert.deepStrictEqual([fx.count(K_ORDER), fx.count(K_ALGO)], [0, 0], `${tag}: 進場單與條件單`)
                    assert.ok(fx.reqs.every((r) => r.key.startsWith('GET ')), `${tag}: 只有讀取類請求`)
                    continue
                }
                n.ok++
                let r = await call.market(fx, { symbolRule: { tickSize: tick, stepSize: step } }, { mode, uTrade, rtp, rsl })
                assert.strictEqual(fx.reqsOf(K_ORDER)[0].p.quantity, eq.str, `${tag}: 進場數量`)
                assert.deepStrictEqual([fx.reqsOf(K_ALGO, isTp)[0].p.triggerPrice, fx.reqsOf(K_ALGO, isSl)[0].p.triggerPrice, r.priceTakeProfit, r.priceStopLoss], [etp.str, esl.str, etp.str, esl.str], `${tag}: 止盈止損價`)
                assert.deepStrictEqual([fx.reqsOf(K_ALGO, isTp)[0].p.quantity, fx.reqsOf(K_ALGO, isSl)[0].p.quantity], [eq.str, eq.str], `${tag}: 條件單數量為成交量`)
            }
            assert.ok(n.ok >= 8 && n.qty0 >= 2 && n.price0 >= 2, `前提: ${JSON.stringify(n)}`)
        })

        it('未給symbolRule時止盈止損價取位為0 ⇒ 進場單之前拒(修前進場後掛保護被拒、部位未受保護): 多單止損價為0、空單止盈價為0、兩者皆為0; 只有GET請求', async () => {
            let cases = [
                //[mode, mark, rtp, rsl, 預期為0之腿]
                ['long', '0.0049', 0.04, 0.02, 'sl'], //止盈 0.005096 ⇒ 0.01, 止損 0.004802 ⇒ 0.00
                ['short', '0.0049', 0.02, 0.04, 'tp'], //止盈(1 - 0.02) × 0.0049 = 0.004802 ⇒ 0.00, 止損 0.005096 ⇒ 0.01
                ['long', '0.004', 0.04, 0.02, 'both'],
            ]
            for (let [mode, mark, rtp, rsl, leg] of cases) {
                for (let byUnits of [false, true]) {
                    let fx = mkFake()
                    fx.ex.markPrice = mark
                    let err = await catchErr(byUnits ? call.units(fx, {}, { mode, rtp, rsl }) : call.market(fx, {}, { mode, rtp, rsl }))
                    let tag = `${mode} ${mark} ${leg} ${byUnits ? 'units' : 'uTrade'}`
                    assert.deepStrictEqual([err.outcome, err.execState, err.state.stage, err.state.entry.reason], ['NOT_ENTERED', 'notExecuted', 'mark', 'protectPriceInvalid'], tag)
                    assert.deepStrictEqual([fx.count(K_ORDER), fx.count(K_ALGO)], [0, 0], tag)
                    assert.ok(fx.reqs.every((r) => r.key.startsWith('GET ')), `${tag}: 只有讀取類請求`)
                }
            }
            //恰進位為1個跳動(0.005 ⇒ 0.01)者照常進場: 多單標記價 0.0052、止損 r 0.02 ⇒ 0.005096 ⇒ 0.01
            let fx = mkFake()
            fx.ex.markPrice = '0.0052'
            let r = await call.market(fx, {}, { mode: 'long', rtp: 0.04, rsl: 0.02 })
            assert.deepStrictEqual([r.priceTakeProfit, r.priceStopLoss], ['0.01', '0.01'])
        })

        it('minNotional: 送任何請求之前判 uTrade; 標記價取得後判 數量 × 標記價(恰等於不拒、差一個最小單位拒), 拒為NOT_ENTERED(notionalInsufficient)且0筆POST', async () => {
            let rule = (mn) => ({ tickSize: '0.01', stepSize: '0.5', minNotional: mn })
            //uTrade 小於 minNotional: 0次請求
            let fx = mkFake(NOTHR)
            let err = await catchErr(call.market(fx, { symbolRule: rule('100.01') }, { uTrade: 100 }))
            assert.strictEqual(err.message, 'invalid uTrade: must not be less than opt.symbolRule.minNotional')
            assert.strictEqual(nReq(fx), 0)
            //標記價 30、uTrade 100、step 0.5 ⇒ 數量 3.0、名義 90
            assert.ok(!belowNotional('90', '3.0', '30') && belowNotional('90.000001', '3.0', '30'), 'oracle')
            let fx2 = mkFake(NOTHR)
            fx2.ex.markPrice = '30.00'
            await call.market(fx2, { symbolRule: rule('90') }, { uTrade: 100 })
            assert.strictEqual(fx2.reqsOf(K_ORDER)[0].p.quantity, '3.0', '恰等於 ⇒ 進場')
            for (let mn of ['90.000001', '90.01', '99.99']) {
                let f = mkFake(NOTHR)
                f.ex.markPrice = '30.00'
                let e = await catchErr(call.market(f, { symbolRule: rule(mn) }, { uTrade: 100 }))
                assert.deepStrictEqual([e.outcome, e.state.stage, e.state.entry.reason], ['NOT_ENTERED', 'mark', 'notionalInsufficient'], mn)
                assert.deepStrictEqual([f.count(K_ORDER), f.count(K_ALGO)], [0, 0], mn)
            }
        })

        it('minNotional與st.notional之補量: 下單金額須不低於minNotional(與st.notional對uTrade之要求同語意; 補量不計入送任何請求之前之判定); 金額足夠時補量後之名義照常進場', async () => {
            let rule = { tickSize: '1', stepSize: '1', minNotional: '10' }
            //st.notional(9.9)小於minNotional(10)之設定: uTrade 9.9 時即使補量後名義可達 10, 仍於送任何請求之前拒(外審提出之邊界, 屬設計: 下單金額即名義之基準)
            let fx = mkFake({ ...NOTHR, notional: 9.9 })
            let err = await catchErr(call.market(fx, { symbolRule: rule }, { uTrade: 9.9 }))
            assert.strictEqual(err.message, 'invalid uTrade: must not be less than opt.symbolRule.minNotional')
            assert.strictEqual(nReq(fx), 0)
            //金額足夠(10): 標記價 3 ⇒ 數量 floor(10 ÷ 3) = 3、名義 9 小於 st.notional 9.9 ⇒ 補 1 個步長為 4(名義 12 不小於 10), 照常進場
            let fx2 = mkFake({ ...NOTHR, notional: 9.9 })
            fx2.ex.markPrice = '3.00'
            await call.market(fx2, { symbolRule: rule }, { uTrade: 10 })
            assert.strictEqual(fx2.reqsOf(K_ORDER)[0].p.quantity, '4', '補量後進場')
        })

        it('與商品資訊之端到端: 查商品資訊(假交易所回filters) → getSymbolRuleFromContractInfor → opt.symbolRule, 送出之數量取MARKET_LOT_SIZE.stepSize、價格取PRICE_FILTER.tickSize', async () => {
            let fx = mkFake(NOTHR)
            fx.ex.markPrice = '3000.37'
            fx.on('GET /fapi/v1/exchangeInfo', [{ reply: { status: 200, body: { symbols: [{ symbol: 'ETHUSDT', status: 'TRADING', filters: [
                { filterType: 'PRICE_FILTER', minPrice: '39.86', maxPrice: '306177', tickSize: '0.25' },
                { filterType: 'LOT_SIZE', stepSize: '0.001', maxQty: '10000', minQty: '0.001' },
                { filterType: 'MARKET_LOT_SIZE', stepSize: '0.005', minQty: '0.005', maxQty: '1000' },
                { filterType: 'MIN_NOTIONAL', notional: '20' },
            ] }] } } }])
            let symb = await webina.opBinaContractQuerySymbolInfor(fx.st, 'ETHUSDT', { forceTest: true })
            let symbolRule = ccu.getSymbolRuleFromContractInfor(symb)
            assert.deepStrictEqual(symbolRule, { tickSize: '0.25', stepSize: '0.005', minNotional: '20' })
            let r = await call.market(fx, { symbolRule }, { uTrade: 100, rtp: 0.04, rsl: 0.02 })
            let eq = stepFloor('100.00', '3000.37', '0.005').str
            let etp = stepProtect('0.04', 1, '3000.37', '1', '0.25').str
            let esl = stepProtect('0.02', -1, '3000.37', '1', '0.25').str
            assert.deepStrictEqual([fx.reqsOf(K_ORDER)[0].p.quantity, r.priceTakeProfit, r.priceStopLoss], [eq, etp, esl])
            //定值(與oracle互證): 100 ÷ 3000.37 = 0.03333 取 0.005 之倍數為 0.030; 3000.37 × 1.04 = 3120.3848 取 0.25 為 3120.50; 3000.37 × 0.98 = 2940.3626 取 0.25 為 2940.25
            assert.deepStrictEqual([eq, etp, esl], ['0.030', '3120.50', '2940.25'])
        })

    })

    describe('合約依單位數定量 opBinaContractMarketUnits', () => {

        it('symbolRule: 止盈止損價取tick(標記價); 數量仍由opt.rule求得, 步長與其一致時逐位同未給symbolRule, 不一致時向下截至symbolRule.stepSize之倍數; 截位為0 ⇒ NOT_ENTERED(quantityInvalid)', async () => {
            //預設規則(由st): stepSize 0.001、minQty 0.001、minNotional 20、緩衝 0.1; 標記價 3000 ⇒ q0 = 8 步 = 0.008
            let base = mkFake()
            await call.units(base, {})
            let q0 = base.reqsOf(K_ORDER)[0].p.quantity
            assert.strictEqual(q0, '0.008')
            //步長一致(0.001): 逐位同
            let fx1 = mkFake()
            let r1 = await call.units(fx1, { symbolRule: { tickSize: '0.25', stepSize: '0.001' } })
            assert.strictEqual(fx1.reqsOf(K_ORDER)[0].p.quantity, q0)
            let etp = stepProtect('0.04', 1, '3000.00', '1', '0.25').str
            let esl = stepProtect('0.02', -1, '3000.00', '1', '0.25').str
            assert.deepStrictEqual([fx1.reqsOf(K_ALGO, isTp)[0].p.triggerPrice, fx1.reqsOf(K_ALGO, isSl)[0].p.triggerPrice, r1.priceTakeProfit, r1.priceStopLoss], [etp, esl, etp, esl])
            //步長較大(0.005): 0.008 向下截為 0.005
            let fx2 = mkFake()
            await call.units(fx2, { symbolRule: { tickSize: '0.01', stepSize: '0.005' } })
            assert.strictEqual(fx2.reqsOf(K_ORDER)[0].p.quantity, stepFloor('0.008', '1', '0.005').str)
            assert.strictEqual(fx2.reqsOf(K_ORDER)[0].p.quantity, '0.005')
            //步長 0.01: 0.008 截為 0 ⇒ 不進場
            let fx3 = mkFake()
            let err = await catchErr(call.units(fx3, { symbolRule: { tickSize: '0.01', stepSize: '0.01' } }))
            assert.deepStrictEqual([err.outcome, err.state.stage, err.state.entry.reason, fx3.count(K_ORDER), fx3.count(K_ALGO)], ['NOT_ENTERED', 'mark', 'quantityInvalid', 0, 0])
        })

        it('minNotional(數量 × 標記價): 0.008 × 3000 = 24 恰等於不拒、24.01 拒(notionalInsufficient, 0筆POST); 取tick使止盈止損價為0者 ⇒ 進場單之前拒(protectPriceInvalid)', async () => {
            let fx = mkFake()
            await call.units(fx, { symbolRule: { tickSize: '0.01', stepSize: '0.001', minNotional: '24' } })
            assert.strictEqual(fx.count(K_ORDER), 1)
            let fx2 = mkFake()
            let err = await catchErr(call.units(fx2, { symbolRule: { tickSize: '0.01', stepSize: '0.001', minNotional: '24.01' } }))
            assert.deepStrictEqual([err.outcome, err.state.stage, err.state.entry.reason, fx2.count(K_ORDER), fx2.count(K_ALGO)], ['NOT_ENTERED', 'mark', 'notionalInsufficient', 0, 0])
            //tick 10000: 止盈 3120 ÷ 10000 = 0.312 步、止損 2940 ÷ 10000 = 0.294 步, 皆四捨五入為0
            let fx3 = mkFake()
            let err3 = await catchErr(call.units(fx3, { symbolRule: { tickSize: '10000', stepSize: '0.001' } }))
            assert.deepStrictEqual([err3.outcome, err3.state.entry.reason, fx3.count(K_ORDER), fx3.count(K_ALGO)], ['NOT_ENTERED', 'protectPriceInvalid', 0, 0])
        })

    })

})
