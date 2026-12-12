import assert from 'assert'
import dig from 'wsemi/src/dig.mjs'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import { blocked, catchErr, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'


//送單之數量與價格以十進位計算(排程第1106項 EB-D6 與同類盤點; 規則 R-ORDERPARAM-07, 見sgud/rule/rulebook_input.md):
//送單之數量為商之截位(現貨限價 uTrade ÷ price、現貨市價之成交量), 止盈止損價為積之四捨五入((1 ± r) × 價格, 現貨市價之價格為成交金額 ÷ 成交量);
//商、積之計算與截位、捨入皆不經浮點之捨入誤差. 修前以浮點計算: 商或積恰落在步長或捨入界上時, 浮點值常落在其下, 截位少1個步長、四捨五入捨錯邊
describe('送單之數量與價格以十進位計算 (本機假伺服器)', function() {
    this.timeout(180000)

    before(async () => {
        await startFake()
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    let opt = { forceTest: true }
    let K_BUY = 'POST /api/v3/order'
    let K_OCO = 'POST /api/v3/orderList/oco'
    let K_OTOCO = 'POST /api/v3/orderList/otoco'
    let K_ALGO = 'POST /fapi/v1/algoOrder'
    let isSl = (p) => p.get('type') === 'STOP_MARKET'
    let isTp = (p) => p.get('type') === 'TAKE_PROFIT_MARKET'
    let nTdid = 0
    let newTdid = () => `td-dc-${Date.now()}-${++nTdid}`

    //獨立之oracle(不引用src): 一般十進位字串之精確運算
    let dec = (str) => {
        let r = /^(\d+)(?:\.(\d+))?$/.exec(str)
        if (r === null) {
            throw new Error(`oracle: not a plain decimal`)
        }
        let fp = r[2] || ''
        return { m: BigInt(r[1] + fp), s: fp.length }
    }
    let p10 = (n) => BigInt(10) ** BigInt(n)
    let fmt = (k, d) => {
        let s = k.toString().padStart(d + 1, '0')
        return d > 0 ? `${s.slice(0, s.length - d)}.${s.slice(s.length - d)}` : s
    }
    //floor(a ÷ b × 10^d)
    let exFloorK = (a, b, d) => {
        let A = dec(a)
        let B = dec(b)
        return A.m * p10(B.s + d) / (B.m * p10(A.s))
    }
    //(1 + sgn × r) × a ÷ b, 四捨五入至d位(恰為半數者進位)
    let exRound = (r, sgn, a, b, d) => {
        let R = dec(r)
        let A = dec(a)
        let B = dec(b)
        let num = (p10(R.s) + BigInt(sgn) * R.m) * A.m * p10(B.s + d)
        let den = p10(R.s + A.s) * B.m
        return fmt((num * BigInt(2) + den) / (den * BigInt(2)), d)
    }
    //修前之浮點寫法, 只用於核對鑑別前提(案例須使修前寫法與十進位不同)
    let oldFloor = (a, b, d) => dig(Math.floor(Number(a) / Number(b) * (10 ** d)) / (10 ** d), d)
    let oldRound = (r, sgn, a, b, d) => dig((1 + sgn * r) * (Number(a) / Number(b)), d)

    //現貨市價之買入回應
    let buyReply = (body) => ({ reply: ({ p }) => ({ status: 200, body: { orderId: 1, clientOrderId: p.get('newClientOrderId'), status: 'FILLED', ...body } }) })

    //EB-D6之案: 商恰落在步長上而修前浮點截位少1個步長者
    //搜法: digPrice=2、digSpotQuantity=d∈{1,2,3,4}; price取整數1~60(送出為'p.00'), uTrade取600~2000分(6.00~20.00, 送出為2位小數);
    //  條件①商恰落在步長上(uTrade × 10^d 為 price 之整數倍, 以BigInt判定) ②修前寫法floor((uTrade ÷ price) × 10^d)比十進位少1; 各d依序取前3組
    let searchOnStep = () => {
        let found = []
        for (let d of [1, 2, 3, 4]) {
            let n = 0
            for (let p = 1; p <= 60 && n < 3; p++) {
                let price = `${p}.00`
                for (let c = 600; c <= 2000 && n < 3; c++) {
                    let uTrade = (c / 100).toFixed(2)
                    let A = dec(uTrade)
                    let B = dec(price)
                    let onStep = (A.m * p10(B.s + d)) % (B.m * p10(A.s)) === BigInt(0)
                    if (!onStep) {
                        continue
                    }
                    let kOld = BigInt(Math.floor(Number(uTrade) / Number(price) * (10 ** d)))
                    if (kOld < exFloorK(uTrade, price, d)) {
                        found.push([uTrade, price, d])
                        n++
                    }
                }
            }
        }
        return found
    }

    it('EB-D6 現貨限價: 商恰落在步長上之有效輸入, 送出之數量為十進位截位(修前少1個步長, 如8.70 ÷ 30 = 0.29送0.28)', async () => {
        let found = searchOnStep()
        //前提: 系統性搜得至少5組(各d各3組), 否則搜法失效
        assert.ok(found.length >= 5, `搜得之組數不足: ${found.length}`)
        //任務書所舉之商0.29、1.15、4.35
        let cases = [['8.70', '30', 2], ['11.50', '10', 2], ['43.50', '10', 2], ...found]
        for (let [uTrade, price, d] of cases) {
            let e = fmt(exFloorK(uTrade, price, d), d)
            //鑑別前提: 修前寫法與十進位不同
            assert.notStrictEqual(oldFloor(uTrade, price, d), e, `前提 ${uTrade}/${price} d=${d}`)
            let fx = mkFake({ digPrice: 2, digSpotQuantity: d })
            let r = await webina.opBinaSpotLimit(fx.st, ott, 'sp-dc', price, uTrade, 0.04, 0.02, opt)
            let p = fx.reqsOf(K_OTOCO)[0].p
            assert.deepStrictEqual([p.workingQuantity, p.pendingQuantity, r.quantity], [e, e, e], `${uTrade}/${price} d=${d}`)
            assert.strictEqual(p.workingPrice, `${Number(price)}.00`, `價格 ${price}`)
        }
    })

    it('EB-D6 現貨限價: 位數逾浮點之有效位數(16、20)時, 數量為十進位逐位之截位(修前為二進位展開之殘值)', async () => {
        for (let [d, e] of [[16, '3.3333333333333333'], [20, '3.33333333333333333333']]) {
            assert.notStrictEqual(oldFloor('10.00', '3.00', d), e, `前提 d=${d}`)
            let fx = mkFake({ digPrice: 2, digSpotQuantity: d })
            let r = await webina.opBinaSpotLimit(fx.st, ott, 'sp-dc', 3, 10, 0.04, 0.02, opt)
            let p = fx.reqsOf(K_OTOCO)[0].p
            assert.deepStrictEqual([p.workingQuantity, p.pendingQuantity, r.quantity], [e, e, e], `d=${d}`)
        }
    })

    it('EB-D6 現貨限價: 價格取至digPrice位後為0 ⇒ 送任何請求之前拒(修前送出價格0、數量空字串之單); 恰進位為最小跳動者照常', async () => {
        for (let [price, dp] of [[0.004, 2], ['0.0049', 2], [0.4, 0]]) {
            let fx = mkFake({ digPrice: dp })
            let err = await catchErr(webina.opBinaSpotLimit(fx.st, ott, 'sp-dc', price, 10, 0.04, 0.02, opt))
            assert.strictEqual(err.message, 'invalid price: must be a positive number after rounding to st.digPrice decimals', `${price} dp=${dp}`)
            assert.strictEqual(fx.reqs.length, 0, `${price} dp=${dp}: 請求數`)
        }
        let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
        await webina.opBinaSpotLimit(fx.st, ott, 'sp-dc', 0.005, 10, 0.04, 0.02, opt)
        let p = fx.reqsOf(K_OTOCO)[0].p
        assert.deepStrictEqual([p.workingPrice, p.workingQuantity], ['0.01', '1000.0000'])
    })

    it('同類 現貨限價: 止盈止損價為(1 ± r) × 價格之十進位四捨五入(修前浮點之積落在半數之下而少1個跳動)', async () => {
        //搜法: 以修前寫法dig((1 ± r) × p, 2)與十進位四捨五入比對, r取0.001起、p取100~999之整數, 依序取得之首組(止盈: 0.001 × 105, 止損: 0.005 × 153)
        let cases = [
            //[price, rTakeProfit, rStopLoss]
            ['105', 0.001, 0.02],
            ['153', 0.04, 0.005],
        ]
        for (let [price, rtp, rsl] of cases) {
            let etp = exRound(String(rtp), 1, price, '1', 2)
            let esl = exRound(String(rsl), -1, price, '1', 2)
            let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
            let r = await webina.opBinaSpotLimit(fx.st, ott, 'sp-dc', price, 10, rtp, rsl, opt)
            let p = fx.reqsOf(K_OTOCO)[0].p
            assert.deepStrictEqual([p.pendingAbovePrice, p.pendingAboveStopPrice, r.priceTakeProfit], [etp, etp, etp], `止盈 ${price} r=${rtp}`)
            assert.deepStrictEqual([p.pendingBelowPrice, p.pendingBelowStopPrice, r.priceStopLoss], [esl, esl, esl], `止損 ${price} r=${rsl}`)
        }
        //鑑別前提: 各案至少一腳修前寫法與十進位不同
        assert.notStrictEqual(oldRound(0.001, 1, '105', '1', 2), exRound('0.001', 1, '105', '1', 2), '前提 止盈')
        assert.notStrictEqual(oldRound(0.005, -1, '153', '1', 2), exRound('0.005', -1, '153', '1', 2), '前提 止損')
        assert.deepStrictEqual([exRound('0.001', 1, '105', '1', 2), exRound('0.005', -1, '153', '1', 2)], ['105.11', '152.24'], 'oracle')
    })

    it('同類 現貨市價: 成交量非一般十進位寫法(指數形、正號、省略整數部分)時, OCO數量仍為十進位截位(修前退回浮點而少1個步長); 前導0正規化', async () => {
        let cases = [
            //[executedQty, OCO數量, 修前]
            ['2.9e-1', '0.29', '0.28'],
            ['+0.29', '0.29', '0.28'],
            ['.29', '0.29', '0.28'],
            ['1.15E0', '1.15', '1.14'],
            ['4.35e0', '4.35', '4.34'],
            ['00.29', '0.29', '00.29'],
        ]
        for (let [q, e, eOld] of cases) {
            let fx = mkFake({ digSpotQuantity: 2 })
            fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: '30.00000000' })])
            let r = await webina.opBinaSpotMarket(fx.st, ott, 'sp-dc', 10, 0.04, 0.02, opt)
            assert.deepStrictEqual([fx.reqsOf(K_OCO)[0].p.quantity, r.quantity], [e, e], `executedQty ${q}`)
            assert.notStrictEqual(eOld, e, `前提 ${q}`)
        }
        //修前之浮點退回寫法確實少1個步長(鑑別前提之依據)
        assert.strictEqual(dig(Math.floor(Number('2.9e-1') * 100) / 100, 2), '0.28')
    })

    it('同類 現貨市價: 止盈止損價為(1 ± r) × 成交金額 ÷ 成交量之十進位四捨五入(修前以浮點之均價與積計算)', async () => {
        let cases = [
            //[cummulativeQuoteQty, executedQty, rTakeProfit, rStopLoss]
            ['210.00000000', '2.00000000', 0.001, 0.02],
            ['306.00000000', '2.00000000', 0.04, 0.005],
            ['31.50000000', '0.30000000', 0.001, 0.005],
        ]
        let nDiff = 0
        for (let [cqq, q, rtp, rsl] of cases) {
            let etp = exRound(String(rtp), 1, cqq, q, 2)
            let esl = exRound(String(rsl), -1, cqq, q, 2)
            nDiff += (oldRound(rtp, 1, cqq, q, 2) !== etp ? 1 : 0) + (oldRound(rsl, -1, cqq, q, 2) !== esl ? 1 : 0)
            let fx = mkFake({ digPrice: 2, digSpotQuantity: 4 })
            fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: cqq })])
            let r = await webina.opBinaSpotMarket(fx.st, ott, 'sp-dc', 10, rtp, rsl, opt)
            let p = fx.reqsOf(K_OCO)[0].p
            assert.deepStrictEqual([p.abovePrice, p.aboveStopPrice, r.priceTakeProfit], [etp, etp, etp], `止盈 ${cqq}/${q}`)
            assert.deepStrictEqual([p.belowStopPrice, r.priceStopLoss], [esl, esl], `止損 ${cqq}/${q}`)
        }
        //鑑別前提: 至少兩腳修前寫法與十進位不同(105.105、152.235)
        assert.ok(nDiff >= 2, `鑑別前提不足: ${nDiff}`)
    })

    it('同類 現貨市價: 成交金額非有效數字(十六進位、Infinity)⇒ BUY_UNPROTECTABLE、不掛OCO(修前以cdbl之值當均價照掛); 缺欄同(修前修後相同)', async () => {
        for (let cqq of ['0x10', 'Infinity', undefined]) {
            let fx = mkFake({ digSpotQuantity: 4 })
            let body = { executedQty: '0.00600000' }
            if (cqq !== undefined) {
                body.cummulativeQuoteQty = cqq
            }
            fx.on(K_BUY, [buyReply(body)])
            let err = await catchErr(webina.opBinaSpotMarket(fx.st, ott, 'sp-dc', 10, 0.04, 0.02, opt))
            assert.deepStrictEqual([err.outcome, err.execState, fx.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 0], `cummulativeQuoteQty ${cqq}`)
        }
    })

    it('同類 現貨市價: 成交金額與均價小於1者照常掛OCO(數量與止盈止損價為十進位); 成交金額為正而均價(成交金額 ÷ 成交量)之浮點值為0者 ⇒ BUY_UNPROTECTABLE、不掛OCO(守衛「均價須大於0」)', async () => {
        //成交金額0.6、成交量2: 均價0.3; 止盈 1.04 × 0.6 ÷ 2 = 0.312 → 0.31, 止損 0.98 × 0.6 ÷ 2 = 0.294 → 0.29
        let [cqq, q] = ['0.60000000', '2.00000000']
        assert.ok(Number(cqq) < 1 && Number(cqq) / Number(q) < 1, '前提: 成交金額與均價皆小於1')
        let [etp, esl] = [exRound('0.04', 1, cqq, q, 2), exRound('0.02', -1, cqq, q, 2)]
        assert.deepStrictEqual([etp, esl], ['0.31', '0.29'], 'oracle')
        let fx = mkFake({ digPrice: 2, digSpotQuantity: 2 })
        fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: cqq })])
        let r = await webina.opBinaSpotMarket(fx.st, ott, 'sp-dc', 10, 0.04, 0.02, opt)
        let p = fx.reqsOf(K_OCO)[0].p
        assert.deepStrictEqual([p.quantity, p.abovePrice, p.belowStopPrice, r.priceTakeProfit, r.priceStopLoss], ['2.00', etp, esl, etp, esl], '小於1之成交金額與均價')

        //成交量1e+300、成交金額1e-300: 成交金額為正, 均價之浮點值下溢為0
        assert.ok(Number('1e-300') > 0 && Number('1e-300') / Number('1e+300') === 0, '前提: 均價之浮點值下溢為0')
        let fx2 = mkFake({ digPrice: 2, digSpotQuantity: 2 })
        fx2.on(K_BUY, [buyReply({ executedQty: '1e+300', cummulativeQuoteQty: '1e-300' })])
        let err = await catchErr(webina.opBinaSpotMarket(fx2.st, ott, 'sp-dc', 10, 0.04, 0.02, opt))
        assert.deepStrictEqual([err.outcome, err.execState, fx2.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 0], '均價之浮點值為0')
    })

    it('同類 合約市價(多、空)與依單位數定量: 止損止盈價為(1 ± r) × 標記價之十進位四捨五入(修前少1個跳動)', async () => {
        let cases = [
            //[mode, markPrice, rTakeProfit, rStopLoss]: 多之止盈為1+r、止損為1-r; 空相反
            ['long', '105.00', 0.001, 0.02],
            ['long', '153.00', 0.04, 0.005],
            ['short', '153.00', 0.005, 0.02],
            ['short', '105.00', 0.04, 0.001],
        ]
        let nDiff = 0
        for (let [mode, mark, rtp, rsl] of cases) {
            let idir = mode === 'long' ? 1 : -1
            let etp = exRound(String(rtp), idir, mark, '1', 2)
            let esl = exRound(String(rsl), -idir, mark, '1', 2)
            nDiff += (oldRound(rtp, idir, mark, '1', 2) !== etp ? 1 : 0) + (oldRound(rsl, -idir, mark, '1', 2) !== esl ? 1 : 0)
            for (let byUnits of [false, true]) {
                let fx = mkFake()
                fx.ex.markPrice = mark
                let r = byUnits
                    ? await webina.opBinaContractMarketUnits(fx.st, ott, mode, newTdid(), 1, rtp, rsl, { ...opt, maxNotional: 1000 })
                    : await webina.opBinaContractMarket(fx.st, ott, mode, newTdid(), 22, rtp, rsl, opt)
                let tag = `${mode} ${mark} ${byUnits ? 'units' : 'uTrade'}`
                assert.deepStrictEqual([fx.reqsOf(K_ALGO, isTp)[0].p.triggerPrice, r.priceTakeProfit], [etp, etp], `止盈 ${tag}`)
                assert.deepStrictEqual([fx.reqsOf(K_ALGO, isSl)[0].p.triggerPrice, r.priceStopLoss], [esl, esl], `止損 ${tag}`)
            }
        }
        //鑑別前提: 四案各有一腳修前寫法與十進位不同
        assert.ok(nDiff >= 4, `鑑別前提不足: ${nDiff}`)
    })

})
