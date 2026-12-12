import assert from 'assert'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import { blocked, catchErr, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'


//下單參數於送單前判定(排程第1095項 EB-D1～EB-D4; 規則 R-ORDERPARAM): 位數、數量、價格、金額等決定下單內容之參數給了而無效即拒(dspec K3之例外),
//一律於送出任何請求(含閘、帳戶設定、標記價、買入)之前判定, 其後以轉換值使用; 有效輸入之送出內容不變
describe('下單參數於送單前判定 (本機假伺服器)', function() {
    this.timeout(180000)

    before(async () => {
        await startFake()
    })
    after(async () => {
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    let opt = { forceTest: true }
    let optSetup = { forceTest: true, setLever: true, setCrossMargin: true, setDualSide: true }
    let K_BUY = 'POST /api/v3/order'
    let K_OCO = 'POST /api/v3/orderList/oco'
    let K_OTOCO = 'POST /api/v3/orderList/otoco'
    let K_ORDER = 'POST /fapi/v1/order'
    let K_ALGO = 'POST /fapi/v1/algoOrder'
    let isSl = (p) => p.get('type') === 'STOP_MARKET'
    let isTp = (p) => p.get('type') === 'TAKE_PROFIT_MARKET'
    let nTdid = 0
    let newTdid = () => `td-op-${Date.now()}-${++nTdid}`

    //show, 案例標籤: 不可讀之值回固定字串(標籤函數自身不得拋錯)
    let show = (v) => {
        try {
            if (typeof v === 'bigint') {
                return `${v}n`
            }
            if (typeof v === 'string') {
                return JSON.stringify(v)
            }
            return String(v)
        }
        catch (err) {
            return '<unreadable>'
        }
    }

    //無效之位數: Infinity(JSON5設定可寫)、十六進位、逾100、負數、小數、非數字、空、包裝物件、BigInt
    let BAD_DIGS = [Infinity, '0x10', 150, 101, -1, 1.5, '3.5', 'abc', '', null, undefined, true, {}, [2], Object(2), 2n]
    let msgDig = (name) => `invalid ${name}: must be an integer from 0 to 100`

    //小數位數
    let decimals = (s) => {
        let i = String(s).indexOf('.')
        return i < 0 ? 0 : String(s).length - i - 1
    }

    //現貨市價之買入回應
    let buyReply = (body) => ({ reply: ({ p }) => ({ status: 200, body: { orderId: 1, clientOrderId: p.get('newClientOrderId'), status: 'FILLED', ...body } }) })

    let runSpotMarket = (fx) => webina.opBinaSpotMarket(fx.st, ott, 'sp-op', 10, 0.04, 0.02, opt)
    let runSpotLimit = (fx) => webina.opBinaSpotLimit(fx.st, ott, 'sp-op', 3000, 10, 0.04, 0.02, opt)
    let runMarket = (fx, uTrade = 22, o = optSetup) => webina.opBinaContractMarket(fx.st, ott, 'long', newTdid(), uTrade, 0.04, 0.02, o)
    let runUnits = (fx) => webina.opBinaContractMarketUnits(fx.st, ott, 'long', newTdid(), 1, 0.04, 0.02, { ...optSetup, maxNotional: 1000 })

    it('EB-D1 現貨市價: st.digSpotQuantity、st.digPrice無效 ⇒ 送單0次, 以固定訊息拒(修前Infinity於買入成交後才拋原生RangeError)', async () => {
        for (let key of ['digSpotQuantity', 'digPrice']) {
            for (let v of BAD_DIGS) {
                let fx = mkFake({ [key]: v })
                let err = await catchErr(runSpotMarket(fx))
                assert.strictEqual(err.message, msgDig(`st.${key}`), `${key} ${show(v)}: 訊息`)
                assert.strictEqual(fx.reqs.length, 0, `${key} ${show(v)}: 送單次數`)
            }
        }
    })

    it('EB-D1 現貨限價(同類): st.digSpotQuantity、st.digPrice無效 ⇒ 送單0次, 以固定訊息拒(修前0x10、150、Infinity使數量或價格被改為整數位)', async () => {
        for (let key of ['digSpotQuantity', 'digPrice']) {
            for (let v of BAD_DIGS) {
                let fx = mkFake({ [key]: v })
                let err = await catchErr(runSpotLimit(fx))
                assert.strictEqual(err.message, msgDig(`st.${key}`), `${key} ${show(v)}: 訊息`)
                assert.strictEqual(fx.reqs.length, 0, `${key} ${show(v)}: 送單次數`)
            }
        }
    })

    it('EB-D1 現貨市價: 有效位數(數字、數字字串、0~100)之OCO數量為成交量之十進位截位、價格恰為指定位數; 買入後無原生錯誤(修前修後相同)', async () => {
        let cases = [
            //[digSpotQuantity, executedQty, OCO數量]
            [4, '0.00689', '0.0068'],
            ['4', '0.00689', '0.0068'],
            [' 4 ', '0.00689', '0.0068'],
            [2, '0.29', '0.29'],
            [0, '2.5', '2'],
            [8, '0.123456789', '0.12345678'],
            [100, '0.00600000', `0.006${'0'.repeat(97)}`],
        ]
        for (let [d, q, eq] of cases) {
            let fx = mkFake({ digSpotQuantity: d })
            fx.on(K_BUY, [buyReply({ executedQty: q, cummulativeQuoteQty: String(Number(q) * 3000) })])
            let r = await runSpotMarket(fx)
            assert.strictEqual(fx.reqsOf(K_OCO)[0].p.quantity, eq, `d=${show(d)}`)
            assert.strictEqual(r.quantity, eq, `d=${show(d)} 回傳`)
            assert.strictEqual(fx.reqs.length, 2, `d=${show(d)} 請求數`)
        }

        //截位後為0: 已成交而不能掛OCO, 回可辨識之BUY_UNPROTECTABLE(execState為executed), 非原生錯誤
        let fx0 = mkFake({ digSpotQuantity: 0 })
        fx0.on(K_BUY, [buyReply({ executedQty: '0.00689', cummulativeQuoteQty: '20.67' })])
        let err0 = await catchErr(runSpotMarket(fx0))
        assert.deepStrictEqual([err0.outcome, err0.execState, fx0.count(K_OCO)], ['BUY_UNPROTECTABLE', 'executed', 0])

        //價格位數: 止盈止損價恰為digPrice位(均價3000, 止盈3120、止損2940)
        for (let d of [0, 2, '2', 8, 100]) {
            let fx = mkFake({ digPrice: d })
            fx.on(K_BUY, [buyReply({ executedQty: '0.00600000', cummulativeQuoteQty: '18.00000000' })])
            await runSpotMarket(fx)
            let p = fx.reqsOf(K_OCO)[0].p
            let n = Number(d)
            let z = n > 0 ? `.${'0'.repeat(n)}` : ''
            assert.deepStrictEqual([p.abovePrice, p.aboveStopPrice, p.belowStopPrice], [`3120${z}`, `3120${z}`, `2940${z}`], `digPrice=${show(d)}`)
        }
    })

    it('EB-D1 現貨限價: 有效位數之數量與價格(修前修後相同)', async () => {
        for (let [dq, dp, eq, ep] of [[4, 2, '0.0033', '3000.00'], ['4', '2', '0.0033', '3000.00'], [8, 8, '0.00333333', '3000.00000000']]) {
            let fx = mkFake({ digSpotQuantity: dq, digPrice: dp })
            await runSpotLimit(fx)
            let p = fx.reqsOf(K_OTOCO)[0].p
            assert.deepStrictEqual([p.workingQuantity, p.pendingQuantity, p.workingPrice], [eq, eq, ep], `dq=${show(dq)} dp=${show(dp)}`)
        }
        //位數0: 數量與價格取至整數(價格3、金額10 ⇒ 數量3.33 截為3)
        let fx0 = mkFake({ digSpotQuantity: 0, digPrice: 0 })
        await webina.opBinaSpotLimit(fx0.st, ott, 'sp-op', 3, 10, 0.04, 0.02, opt)
        let p0 = fx0.reqsOf(K_OTOCO)[0].p
        assert.deepStrictEqual([p0.workingQuantity, p0.pendingQuantity, p0.workingPrice], ['3', '3', '3'])
        //位數0而數量取位後為0(金額10、價格3000 ⇒ 0.0033 截為0): 排程第1111項(規則8)起於送單前拒; 修前送出數量'0'之OTOCO
        let fxz = mkFake({ digSpotQuantity: 0, digPrice: 0 })
        let errz = await catchErr(runSpotLimit(fxz))
        assert.strictEqual(errz.message, 'invalid quantity: must be greater than 0 after truncating to st.digSpotQuantity decimals')
        assert.strictEqual(fxz.reqs.length, 0)
        let fx = mkFake({ digSpotQuantity: 100, digPrice: 100 })
        await runSpotLimit(fx)
        let p = fx.reqsOf(K_OTOCO)[0].p
        assert.deepStrictEqual([decimals(p.workingQuantity), decimals(p.workingPrice), p.workingPrice], [100, 100, `3000.${'0'.repeat(100)}`])
    })

    it('EB-D2 合約市價(同類): st.digPrice、st.digContractQuantity無效 ⇒ 任何請求(含閘、帳戶設定)前以固定訊息拒(修前於標記價後才失敗或以整數位送止損止盈)', async () => {
        for (let key of ['digPrice', 'digContractQuantity']) {
            for (let v of BAD_DIGS) {
                let fx = mkFake({ [key]: v })
                let err = await catchErr(runMarket(fx))
                assert.strictEqual(err.message, msgDig(`st.${key}`), `${key} ${show(v)}: 訊息`)
                assert.strictEqual(fx.reqs.length, 0, `${key} ${show(v)}: 請求數`)
            }
        }
        //依單位數定量共用st.digPrice
        for (let v of BAD_DIGS) {
            let fx = mkFake({ digPrice: v })
            let err = await catchErr(runUnits(fx))
            assert.strictEqual(err.message, msgDig('st.digPrice'), `units digPrice ${show(v)}: 訊息`)
            assert.strictEqual(fx.reqs.length, 0, `units digPrice ${show(v)}: 請求數`)
        }
    })

    it('EB-D2 合約市價: 有效位數之進場數量與止損止盈價(修前修後相同); 小數寫法之位數("3.0")以轉換值使用(修前於標記價後拋原生SyntaxError)', async () => {
        for (let [dp, dq] of [[2, 3], ['2', '3'], [' 2 ', ' 3 '], [8, 3], [100, 3], [0, 3]]) {
            let fx = mkFake({ digPrice: dp, digContractQuantity: dq })
            let r = await runMarket(fx, 22, opt)
            let n = Number(dp)
            let z = n > 0 ? `.${'0'.repeat(n)}` : ''
            assert.strictEqual(fx.reqsOf(K_ORDER)[0].p.quantity, '0.007', `dp=${show(dp)} dq=${show(dq)}`)
            assert.strictEqual(fx.reqsOf(K_ALGO, isSl)[0].p.triggerPrice, `2940${z}`, `dp=${show(dp)} 止損`)
            assert.strictEqual(fx.reqsOf(K_ALGO, isTp)[0].p.triggerPrice, `3120${z}`, `dp=${show(dp)} 止盈`)
            assert.strictEqual(r.quantity, '0.007')
        }
        let fx = mkFake({ digPrice: '2.0', digContractQuantity: '3.0' })
        let r = await runMarket(fx, 22, opt)
        assert.deepStrictEqual([fx.reqsOf(K_ORDER)[0].p.quantity, fx.reqsOf(K_ALGO, isSl)[0].p.triggerPrice, r.quantity], ['0.007', '2940.00', '0.007'])
    })

    it('EB-D3 合約市價: uTrade取至2位小數後須大於0, st.uTrade、st.notional、st.quantityLow給了須為有效數字; 皆於任何請求(含帳戶設定)前拒(修前於帳戶設定、標記價之後才失敗)', async () => {
        let unset = { uTrade: undefined, notional: undefined, quantityLow: undefined }
        let MSG_U = 'invalid uTrade: must be a number not less than 0.01 after rounding to 2 decimals'
        let cases = [
            [unset, 0.004, MSG_U],
            [unset, '0.004', MSG_U],
            [unset, 0, MSG_U],
            [unset, '0', MSG_U],
            [{ uTrade: null, notional: null }, -1, MSG_U],
            [{ uTrade: '', notional: '' }, -0.5, MSG_U],
            [{ uTrade: 'abc' }, 22, 'invalid st.uTrade: must be a valid number'],
            [{ uTrade: '0x10' }, 22, 'invalid st.uTrade: must be a valid number'],
            [{ uTrade: Infinity }, 22, 'invalid st.uTrade: must be a valid number'],
            [{ uTrade: true }, 22, 'invalid st.uTrade: must be a valid number'],
            [{ notional: 'abc' }, 22, 'invalid st.notional: must be a valid number'],
            [{ notional: '0x10' }, 22, 'invalid st.notional: must be a valid number'],
            [{ notional: {} }, 22, 'invalid st.notional: must be a valid number'],
            [{ quantityLow: '0x10' }, 22, 'invalid st.quantityLow: must be a valid number'],
            [{ quantityLow: true }, 22, 'invalid st.quantityLow: must be a valid number'],
            [{ quantityLow: 'abc' }, 22, 'invalid st.quantityLow: must be a valid number'],
        ]
        for (let [extra, u, msg] of cases) {
            let fx = mkFake(extra)
            let err = await catchErr(runMarket(fx, u))
            assert.strictEqual(err.message, msg, `${show(extra.uTrade)} ${show(extra.notional)} ${show(extra.quantityLow)} uTrade ${show(u)}: 訊息`)
            assert.strictEqual(fx.reqs.length, 0, `${show(extra.uTrade)} ${show(extra.notional)} ${show(extra.quantityLow)} uTrade ${show(u)}: 請求數`)
        }
    })

    it('EB-D3 邊界與未給: uTrade 0.005(取至2位為0.01)通過送單前之檢查; st.uTrade、st.notional、st.quantityLow未給(undefined、null、空字串)不檢(修前修後相同)', async () => {
        //0.005: 送單前不拒, 標記價後數量為0 ⇒ NOT_ENTERED(stage mark), 依價格之失敗
        let fx = mkFake({ uTrade: undefined, notional: undefined, quantityLow: undefined })
        let err = await catchErr(runMarket(fx, 0.005, opt))
        assert.deepStrictEqual([err.outcome, err.state.stage, err.state.entry.reason, fx.count(K_ORDER)], ['NOT_ENTERED', 'mark', 'quantityInvalid', 0])

        //未給: 不檢下限與門檻, 依金額向下取整送出
        for (let v of [undefined, null, '']) {
            let fx2 = mkFake({ uTrade: v, notional: v, quantityLow: v })
            await runMarket(fx2, 22, opt)
            assert.strictEqual(fx2.reqsOf(K_ORDER)[0].p.quantity, '0.007', show(v))
        }

        //有效數字之字串寫法: st.notional '2e1'同20(2210時補量至0.010)
        let fx3 = mkFake({ uTrade: ' 5 ', notional: '2e1', quantityLow: '1e-3' })
        fx3.ex.markPrice = '2210.00'
        await runMarket(fx3, 22, opt)
        assert.strictEqual(fx3.reqsOf(K_ORDER)[0].p.quantity, '0.010')
    })

    it('EB-D3 邊界: uTrade恰等於st.uTrade(含字串寫法)時不拒、依金額送出; 低於st.uTrade即於任何請求前拒(修前修後相同)', async () => {
        //規則: uTrade不得低於st.uTrade(等於可)
        for (let [stU, u] of [[22, 22], ['22', 22], [' 22.00 ', '22']]) {
            let fx = mkFake({ uTrade: stU, notional: undefined, quantityLow: undefined })
            await runMarket(fx, u, opt)
            assert.strictEqual(fx.reqsOf(K_ORDER)[0].p.quantity, '0.007', `${show(stU)} ${show(u)}`)
        }
        let fx2 = mkFake({ uTrade: 22, notional: undefined, quantityLow: undefined })
        let err = await catchErr(runMarket(fx2, 21.99, opt))
        assert.strictEqual(err.message, 'invalid uTrade: must not be less than st.uTrade')
        assert.strictEqual(fx2.reqs.length, 0)
    })

    it('EB-D4 補掛保護: quantity、priceStopLoss、priceTakeProfit以轉換值送出(修前空白、正號、科學記號原字串送交易所)', async () => {
        let cases = [
            [' 0.007 ', ' 2900 ', ' 3100 '],
            ['+0.007', '+2900', '+3100'],
            ['7e-3', '2.9e3', '31e2'],
            ['.007', '2900.', '3100.'],
            ['0.7E-2', '29E+2', '3.1e+3'],
        ]
        for (let [q, sl, tp] of cases) {
            let fx = mkFake()
            fx.ex.positions.LONG = 0.007
            let r = await webina.opBinaContractPlaceProtection(fx.st, 'td-p4', 'long', q, sl, tp, opt)
            let ps = fx.reqsOf(K_ALGO, isSl)[0].p
            let pt = fx.reqsOf(K_ALGO, isTp)[0].p
            assert.deepStrictEqual([ps.quantity, ps.triggerPrice, pt.quantity, pt.triggerPrice], ['0.007', '2900', '0.007', '3100'], `${show(q)} ${show(sl)} ${show(tp)}`)
            assert.deepStrictEqual([r.sl.status, r.tp.status], ['placed', 'placed'])
        }
    })

    it('EB-D4 補掛保護: 一般十進位寫法與數字之送出內容不變(修前修後相同)', async () => {
        let cases = [
            ['0.007', 2900, 3100, ['0.007', '2900', '0.007', '3100']],
            [0.007, '2900.50', '3100.25', ['0.007', '2900.50', '0.007', '3100.25']],
            ['0.0070', 2900.5, '3100', ['0.0070', '2900.5', '0.0070', '3100']],
        ]
        for (let [q, sl, tp, e] of cases) {
            let fx = mkFake()
            fx.ex.positions.LONG = 0.007
            await webina.opBinaContractPlaceProtection(fx.st, 'td-p4', 'long', q, sl, tp, opt)
            let ps = fx.reqsOf(K_ALGO, isSl)[0].p
            let pt = fx.reqsOf(K_ALGO, isTp)[0].p
            assert.deepStrictEqual([ps.quantity, ps.triggerPrice, pt.quantity, pt.triggerPrice], e, `${show(q)} ${show(sl)} ${show(tp)}`)
        }
    })

    //同類盤點之結論(不是缺陷): MarketEntry以cdbl(qty)轉為數字送出, SDK(@binance/common之normalizeScientificNumbers)於REST請求展開數字之指數形, 修前即送一般十進位; 本案釘住此依賴契約(SDK改變時轉紅)
    it('同類: MarketEntry之數量為指數形(5e-7、"5e-7")時送出一般十進位(轉為數字後由SDK展開, 修前即然); 一般寫法不變', async () => {
        for (let [q, e] of [[5e-7, '0.0000005'], ['5e-7', '0.0000005'], ['0.007', '0.007'], [0.007, '0.007'], [' 0.0070 ', '0.007']]) {
            let fx = mkFake()
            await webina.opBinaContractMarketEntry(fx.st, 'ETHUSDT', 'BUY', 'LONG', q, opt)
            assert.strictEqual(fx.reqsOf(K_ORDER)[0].p.quantity, e, show(q))
        }
    })

})
