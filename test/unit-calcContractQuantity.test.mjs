import assert from 'assert'
import ott from 'w-trade-backtest/src/ott.mjs'
import webina from '../src/WExchangeBinance.mjs'
import calcContractQuantity, { checkUTradeNotional } from '../src/calcContractQuantity.mjs'


//合約下單數量計算(不連網)
//規則: 向下取整至step; 取整後名義(價格*數量)<notional時只補1個step; 取整後不足quantityLow或為0拋錯不補量; uTrade<notional拋錯
//交易所依據: ETHUSDT之MIN_NOTIONAL為20、stepSize為0.001, MARKET單以標記價計算名義, 不足回-4164
//價格以「分」為整數單位掃描, 名義以整數比較: 價格(分)*步數>=notional*100*1000, 不經浮點
describe('合約下單數量計算 calcContractQuantity (不連網)', function() {
    this.timeout(180000)

    let C0 = 100000 //1000.00
    let C1 = 600000 //6000.00
    let opt = { quantityLow: 0.001, notional: 20 }

    //精確取整步數 floor(uTrade*1000/price), uTrade與price皆以分為單位之整數
    let kFloorExact = (uCents, c) => {
        return Number((BigInt(uCents) * BigInt(1000)) / BigInt(c))
    }

    //3位小數之數量字串轉步數, 不經浮點
    let toSteps = (q) => {
        return Number(q.replace('.', ''))
    }

    it('全掃1000.00~6000.00: 名義足夠者數量同取整、不足者只補1個step、名義皆>=20、格式恰3位小數', () => {
        for (let c = C0; c <= C1; c++) {
            let q = calcContractQuantity('22.00', c / 100, 3, opt)

            //數量為恰有3位小數之字串, 無浮點殘值(stepSize 0.001)
            if (!/^\d+\.\d{3}$/.test(q)) {
                assert.fail(`格式 price=${c / 100} quantity=${q}`)
            }

            let k = toSteps(q)
            let kOld = kFloorExact(2200, c)
            if (c * kOld >= 2000000) {
                //取整後名義>=notional者, 數量與向下取整相同(原本會成交之單不變)
                if (k !== kOld) {
                    assert.fail(`不變 price=${c / 100} k=${k} kOld=${kOld}`)
                }
            }
            else {
                //取整後名義<notional者, 只補1個step
                if (k !== kOld + 1) {
                    assert.fail(`補量 price=${c / 100} k=${k} kOld=${kOld}`)
                }
            }

            //名義>=notional(交易所MIN_NOTIONAL)
            if (c * k < 2000000) {
                assert.fail(`名義 price=${c / 100} k=${k}`)
            }
        }
    })

    it('報告所列落帶價位補1個step後名義>=20; 名義足夠之價位維持原數量', () => {
        //取整後名義<20之價位, 補1個step
        let cases = [
            [2210, '0.010'], //取整0.009名義19.89
            [2450, '0.009'], //取整0.008名義19.60
            [2800, '0.008'], //取整0.007名義19.60
            [3200, '0.007'], //取整0.006名義19.20
            [3800, '0.006'], //取整0.005名義19.00
            [4500, '0.005'], //取整0.004名義18.00
            [4900, '0.005'], //取整0.004名義19.60
        ]
        for (let [p, qe] of cases) {
            assert.strictEqual(calcContractQuantity('22.00', p, 3, opt), qe, `price=${p}`)
        }

        //取整後名義>=20之價位, 維持原數量(0.007名義21.26); 價格為API字串(含尾零)時同數值輸入
        assert.strictEqual(calcContractQuantity('22.00', 3036.72, 3, opt), '0.007')
        assert.strictEqual(calcContractQuantity('22.00', '3036.72000000', 3, opt), '0.007')
    })

    it('整數運算: 結果等於精確取整, 不受浮點誤差影響', () => {
        //33.33/1333.20*1000恰為25, 浮點計算會得24.999...而少1個step
        assert.strictEqual(calcContractQuantity('33.33', 1333.20, 3), '0.025')

        //不設notional時全掃, 步數皆等於精確取整
        for (let c = C0; c <= C1; c++) {
            let k = toSteps(calcContractQuantity('33.33', c / 100, 3))
            if (k !== kFloorExact(3333, c)) {
                assert.fail(`精確 price=${c / 100} k=${k} exact=${kFloorExact(3333, c)}`)
            }
        }
    })

    it('未設notional時不補量, 結果同向下取整', () => {
        //settings未設notional時主函式取得'', 全掃
        for (let c = C0; c <= C1; c++) {
            let k = toSteps(calcContractQuantity('22.00', c / 100, 3, { quantityLow: 0.001, notional: '' }))
            if (k !== kFloorExact(2200, c)) {
                assert.fail(`未設 price=${c / 100} k=${k}`)
            }
        }

        //undefined、null亦視為未設定; 2210取整後名義19.89, 不補量應得0.009
        //給了而非有效數字(如'abc')不再視為未設定而即拒(排程第1095項, R-ORDERPARAM), 見下方「opt.quantityLow、opt.notional」案
        for (let notional of [undefined, null]) {
            assert.strictEqual(calcContractQuantity('22.00', 2210, 3, { quantityLow: 0.001, notional }), '0.009', `notional=${notional}`)
        }
    })

    it('取整後不足quantityLow或為0時拋錯, 不補量', () => {
        //30000時取整為0, 不補成0.001(約30u)
        assert.throws(() => calcContractQuantity('22.00', 30000, 3, opt), /quantityLow/)

        //15000時取整為0.001, 不足quantityLow 0.002
        assert.throws(() => calcContractQuantity('22.00', 15000, 3, { quantityLow: 0.002, notional: 20 }), /quantityLow/)

        //未給quantityLow時取整為0亦拋錯
        assert.throws(() => calcContractQuantity('22.00', 30000, 3, { notional: 20 }), /quantity/)
        assert.throws(() => calcContractQuantity('22.00', 30000, 3), /quantity/)
    })

    it('uTrade < notional 拋錯', () => {
        assert.throws(() => checkUTradeNotional('19.99', 20), /notional/)
        assert.doesNotThrow(() => checkUTradeNotional('20.00', 20))

        //未設notional不檢
        assert.doesNotThrow(() => checkUTradeNotional('19.99', ''))

        //2400時若僅補量可得0.009名義21.6, 但uTrade低於notional即拋錯
        assert.throws(() => calcContractQuantity('19.99', 2400, 3, opt), /notional/)
    })

    it('checkUTradeNotional 之notional只於大於0之有效數字時生效(數字或數字字串), 其餘(0、負值、非十進位寫法、溢位與下溢、非數字型別)視為未設定而不檢', () => {
        //生效者: uTrade低於之即拒, 恰等於不拒
        for (let [v, n] of [[1, 1], [0.5, 0.5], ['1', 1], [' 1 ', 1], ['1e3', 1000], ['+1', 1], ['.5', 0.5]]) {
            assert.throws(() => checkUTradeNotional(n / 2, v), { message: 'invalid uTrade: must not be less than notional' }, JSON.stringify(v))
            assert.doesNotThrow(() => checkUTradeNotional(n, v), JSON.stringify(v))
        }
        //不生效者: uTrade取遠低於任何門檻之負值, 若生效即拒
        for (let v of [0, -0, '0', -1, '-1', '0x10', '0b1', '1e400', '1e-400', Infinity, NaN, 'Infinity', true, [5], 1n, new Date(5), {}, '', ' ', 'abc', null, undefined]) {
            assert.doesNotThrow(() => checkUTradeNotional(-1e9, v), `${typeof v} ${String(v)}`)
        }
    })

    it('經opBinaContractMarket時, uTrade < notional 於任何API呼叫前拋錯', async () => {
        //basePathTest指向未開之本機埠: 若先呼叫API會得連線錯誤而非notional錯誤
        let st = {
            symbol: 'ETHUSDT',
            uTrade: 10,
            notional: 20,
            quantityLow: 0.001,
            digPrice: 2,
            digContractQuantity: 3,
            binance: {
                forTest: true,
                basePathTest: 'http://127.0.0.1:9',
                apiContractTest: { key: 'k', secret: 's' },
            },
        }
        await assert.rejects(webina.opBinaContractMarket(st, ott, 'long', 'tdid-unit', 19.5, 0.08, 0.05, { forceTest: true }), /notional/)
    })

    it('無效輸入拋錯', () => {
        for (let u of ['abc', 0, -1, '']) {
            assert.throws(() => calcContractQuantity(u, 3000, 3), Error, `uTrade=${u}`)
        }
        for (let p of ['abc', 0, -1, '']) {
            assert.throws(() => calcContractQuantity('22.00', p, 3), Error, `price=${p}`)
        }
        for (let d of ['', -1, 1.5, 'abc']) {
            assert.throws(() => calcContractQuantity('22.00', 3000, d), Error, `digContractQuantity=${d}`)
        }
    })

    //以下為排程第1095項(EB-D2、EB-D5; 規則 R-ORDERPARAM): 位數、金額、價格與數量門檻屬影響下單數量之參數(dspec K3之例外), 給了而無效即拒、以轉換值使用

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

    //十進位字串(至多8位小數)轉放大1e8之BigInt, 不經浮點
    let big8 = (s) => {
        let [a, b = ''] = s.split('.')
        return BigInt(a + b.padEnd(8, '0'))
    }

    //步數k格式化為恰d位小數之字串
    let fmtSteps = (k, d) => {
        let s = k.toString().padStart(d + 1, '0')
        return d > 0 ? `${s.slice(0, -d)}.${s.slice(-d)}` : s
    }

    let MSG_DIG = 'invalid digContractQuantity: must be an integer from 0 to 100'

    it('EB-D2 位數無效(十六進位、逾100、Infinity、小數、非數字、包裝物件、BigInt等)即拒, 訊息固定(修前0x10與150靜默得"2"、Infinity拋原生RangeError)', () => {
        for (let d of ['0x10', 150, 101, '101', Infinity, -Infinity, NaN, -1, 1.5, '3.5', '1e400', 'Infinity', '0b11', ' ', null, undefined, true, [], {}, [3], Object(3), 3n]) {
            assert.throws(() => calcContractQuantity(100, 50, d), { message: MSG_DIG }, show(d))
        }
    })

    it('EB-D2 有效位數(數字、數字字串、前後空白; 0~8)之口數同精確取整(修前修後相同)', () => {
        //oracle: k = floor(uTrade*1e8 * 10^d / (price*1e8)), 十進位字串直接轉BigInt
        let nChecked = 0
        for (let d = 0; d <= 8; d++) {
            for (let p of ['2210', '3036.72', '1333.2', '0.0123', '87654.32', '1.23456789']) {
                let k = (big8('2200.00') * 10n ** BigInt(d)) / big8(p)
                for (let dv of [d, String(d), ` ${d} `]) {
                    if (k <= 0n) {
                        assert.throws(() => calcContractQuantity('2200.00', p, dv), /must be greater than 0/, `d=${show(dv)} p=${p}`)
                    }
                    else {
                        assert.strictEqual(calcContractQuantity('2200.00', p, dv), fmtSteps(k, d), `d=${show(dv)} p=${p}`)
                        nChecked++
                    }
                }
            }
        }
        assert.ok(nChecked >= 140, `有效案不足: ${nChecked}`)

        //上界100: 100*1e2/50恰為2之整數倍
        assert.strictEqual(calcContractQuantity(100, 50, 100), `2.${'0'.repeat(100)}`)
        assert.strictEqual(calcContractQuantity(100, 50, '100'), `2.${'0'.repeat(100)}`)
        assert.strictEqual(calcContractQuantity(100, 50, 0), '2')
    })

    it('EB-D2 有效位數之小數或指數寫法(如"3.0"、"3e0")以轉換值使用(修前BigInt拋原生SyntaxError)', () => {
        for (let dv of ['3.0', '3e0', '0.3e1']) {
            assert.strictEqual(calcContractQuantity('22.00', 2210, dv, { quantityLow: 0.001, notional: 20 }), '0.010', show(dv))
        }
    })

    it('EB-D5 uTrade、price不收十六進位、Infinity等(修前0x10當16、Infinity拋原生錯誤); 有效數字之各寫法以轉換值計算', () => {
        let opt = { quantityLow: 0.001, notional: 20 }
        for (let u of ['0x10', Infinity, 'Infinity', '1e400', '0b11', Object(22), true, [22], 0, -1]) {
            assert.throws(() => calcContractQuantity(u, 2210, 3, opt), { message: 'invalid uTrade: must be a positive number' }, `uTrade ${show(u)}`)
        }
        for (let p of ['0x10', Infinity, 'Infinity', '1e400', '0b11', Object(2210), true, [2210], 0, -1]) {
            assert.throws(() => calcContractQuantity('22.00', p, 3, opt), { message: 'invalid price: must be a positive number' }, `price ${show(p)}`)
        }
        for (let [u, p] of [[' 22 ', 2210], ['2.2e1', 2210], ['+22', '2.21e3'], ['22.000', ' 2210 '], [22, '2210.00000000']]) {
            assert.strictEqual(calcContractQuantity(u, p, 3, opt), '0.010', `${show(u)} ${show(p)}`)
        }
    })

    it('opt.quantityLow、opt.notional: 未給(undefined、null、空字串)不檢; 給了而非有效數字即拒(修前0x10當16、abc當未設定)', () => {
        for (let k of ['quantityLow', 'notional']) {
            for (let v of ['0x10', 'abc', Infinity, 'Infinity', true, {}, [20], ' ']) {
                assert.throws(() => calcContractQuantity('22.00', 2210, 3, { quantityLow: 0.001, notional: 20, [k]: v }), { message: `invalid opt.${k}: must be a valid number` }, `${k} ${show(v)}`)
            }
        }
        //未給: 不補量(0.009)、不檢下限
        for (let v of [undefined, null, '']) {
            assert.strictEqual(calcContractQuantity('22.00', 2210, 3, { quantityLow: v, notional: v }), '0.009', show(v))
        }
        //有效數字之字串寫法同數字
        assert.strictEqual(calcContractQuantity('22.00', 2210, 3, { quantityLow: ' 0.001 ', notional: '2e1' }), '0.010')
        assert.throws(() => calcContractQuantity('22.00', 15000, 3, { quantityLow: '+2e-3', notional: 20 }), /quantityLow/)
    })

    it('uTrade、notional介於0與1之間(含1)仍為有效值: uTrade照常計算, notional照常補量與檢查(規則為大於0, 非大於1)', () => {
        //R-ORDERPARAM: uTrade須為大於0之有效數字; 0.5U、價0.3、0位 ⇒ floor(0.5/0.3)=1; 恰為1亦有效: 1U、價0.5 ⇒ 2
        assert.strictEqual(calcContractQuantity(0.5, 0.3, 0), '1')
        assert.strictEqual(calcContractQuantity(1, 0.5, 0), '2')

        //取整後名義<notional時只補1個step: 1U、價0.3、0位取整3口名義0.9<1 ⇒ 4; 0.5U、價0.3、1位取整1.6名義0.48<0.5 ⇒ 1.7
        assert.strictEqual(calcContractQuantity(1, 0.3, 0, { notional: 1 }), '4')
        assert.strictEqual(calcContractQuantity(0.5, 0.3, 1, { notional: 0.5 }), '1.7')

        //uTrade<notional拋錯: notional為1亦生效
        assert.throws(() => calcContractQuantity(0.5, 3000, 3, { notional: 1 }), { message: 'invalid uTrade: must not be less than notional' })
        assert.throws(() => checkUTradeNotional(0.5, 1), { message: 'invalid uTrade: must not be less than notional' })
    })

    it('同類(EB-D6): 放大至8位小數與數量之格式化以十進位計算(修前Math.round(Number(v) × 1e8)於金額或價格逾約3.4e7時差1而少1個步長、位數逾約15時數量為二進位展開之殘值)', () => {
        //R-ORDERPARAM-07; oracle: k = floor(big8(uTrade) × 10^d ÷ big8(price)), 十進位字串直接轉BigInt
        for (let [u, p, d] of [['73661136.32', '2', 2], ['83296432.10', '5', 2], ['10', '3', 16], ['10', '3', 20], ['2200.00', '3036.72', 8]]) {
            assert.strictEqual(calcContractQuantity(u, p, d), fmtSteps(big8(u) * 10n ** BigInt(d) / big8(p), d), `${u}/${p} d=${d}`)
        }
        assert.deepStrictEqual([calcContractQuantity('73661136.32', '2', 2), calcContractQuantity('10', '3', 20)], ['36830568.16', '3.33333333333333333333'])
        //鑑別前提: 修前之放大於上兩額不精確
        assert.notStrictEqual(BigInt(Math.round(Number('73661136.32') * 1e8)), big8('73661136.32'))
        assert.notStrictEqual(BigInt(Math.round(Number('83296432.10') * 1e8)), big8('83296432.10'))

        //多於8位小數者四捨五入至8位(既有之設計; 標記價至多8位小數): 2210.000000006 ⇒ 2210.00000001, 22.10 ÷ 之 ⇒ 0.009(若捨去則0.010)
        assert.strictEqual(calcContractQuantity('22.10', '2210.000000006', 3), '0.009')
        //恰為半數者進位: 0.000000015 ⇒ 0.00000002(修前浮點之1.4999…捨去為0.00000001), 0.03 ÷ 之 ⇒ 1500000
        assert.strictEqual(calcContractQuantity('0.03', '0.000000015', 0), '1500000')
        assert.strictEqual(Math.round(Number('0.000000015') * 1e8), 1, '鑑別前提: 修前捨去')
    })

})
