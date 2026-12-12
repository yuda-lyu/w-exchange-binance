import assert from 'assert'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
//新匯出以命名空間取得: 修前版無此匯出時各案以TypeError(紅)呈現, 不使整檔載入失敗
import * as cop from '../src/checkOrderParams.mjs'
import * as ccq from '../src/calcContractQuantity.mjs'
import * as ccu from '../src/calcContractUnitsQuantity.mjs'
import { belowNotional, ratOf, stepFloor, stepProtect, stepRound } from './tools/decOracle.mjs'


//opt.symbolRule(呼叫端注入之交易規則 { tickSize, stepSize, minNotional }, 與交易所filters同語意)之共用函數(R-ORDERPARAM-08, 見sgud/rule/rulebook_input.md):
//  數量依stepSize之整數倍向下截, 價格(限價、止盈止損價)依tickSize之整數倍四捨五入, 全程十進位定點; minNotional給了時數量 × 價格不足即拒; 取位後為0即拒
describe('opt.symbolRule 之共用函數 (不連網)', function() {
    this.timeout(180000)

    //show, 案例標籤: 不可讀之值回固定字串(標籤函數自身不得拋錯)
    let show = (v) => {
        try {
            if (typeof v === 'bigint') {
                return `${v}n`
            }
            if (typeof v === 'string') {
                return JSON.stringify(v)
            }
            if (typeof v === 'function') {
                return '<function>'
            }
            return String(v)
        }
        catch (err) {
            return '<unreadable>'
        }
    }

    //mulberry32, 固定種子之亂數, 每次執行相同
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

    //以讀取即拋錯之物件為輸入
    let revoked = () => {
        let { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        return proxy
    }
    let throwing = () => ({ get tickSize() {
        throw new Error('SECRET-GETTER')
    }, stepSize: '1' })

    //被測物之正規化結果轉字串: 值 = m × 10^-s
    let valStr = (x) => cop.decStr(x.m, x.s)

    //訊息固定且不回顯值
    let assertThrows = (fn, msg, label) => {
        let err = null
        try {
            fn()
        }
        catch (e) {
            err = e
        }
        assert.ok(err !== null, `${label}: 應拋錯`)
        assert.ok(err.message === msg, `${label}: 訊息應為固定之 ${msg}, 得 ${String(err.message).slice(0, 80)}`)
    }

    let RULE = (o = {}) => ({ tickSize: '0.01', stepSize: '0.001', ...o })

    //步長(字串或數字)轉被測函數所用之十進位定點(經readSymbolRule)
    let stepOf = (s) => cop.readSymbolRule({ tickSize: s, stepSize: s }).step

    //去小數尾端0之迴圈為同步之while: 條件寫錯而成無窮迴圈時, mocha之逾時無法中斷(整個測試行程懸置, 其後之案連同摘要皆不出現);
    //故於子行程呼叫並由父行程設逾時, 使其以失敗呈現. 本案直接置於最外層suite(同一suite之案先於其子suite執行), 先於其後在本行程內呼叫readSymbolRule之各案
    it('readSymbolRule之去小數尾端0必結束(子行程加逾時守門): 帶尾端0之tickSize、stepSize、minNotional與整數', () => {
        let tool = fileURLToPath(new URL('./tools/probeReadSymbolRule.mjs', import.meta.url))
        let cases = [
            [{ tickSize: '0.500', stepSize: '0.25', minNotional: '5.0' }, { tick: '0.5', step: '0.25', minNotional: '5.0' }],
            [{ tickSize: '100', stepSize: '10', minNotional: 0 }, { tick: '100', step: '10', minNotional: '0' }],
            [{ tickSize: '0.0100', stepSize: '1.000' }, { tick: '0.01', step: '1', minNotional: null }],
        ]
        for (let [input, expected] of cases) {
            let rs = spawnSync(process.execPath, [tool, JSON.stringify(input)], { encoding: 'utf8', timeout: 20000, windowsHide: true })
            assert.ok(rs.error === undefined && rs.status === 0, `子行程應正常結束(error ${rs.error ? rs.error.code : '無'}, status ${rs.status}, signal ${rs.signal}), 輸入 ${JSON.stringify(input)}`)
            assert.deepStrictEqual(JSON.parse(rs.stdout), expected, JSON.stringify(input))
        }
    })

    describe('readSymbolRule: 未給與有效形', () => {

        it('未給(undefined、null)回null; 給了(含 {})即檢', () => {
            assert.strictEqual(cop.readSymbolRule(undefined), null)
            assert.strictEqual(cop.readSymbolRule(null), null)
            assert.throws(() => cop.readSymbolRule({}), /invalid opt\.symbolRule\.tickSize/)
        })

        it('tickSize、stepSize收一般十進位字串與數字、去頭尾空白、指數形(依toPlainNum既有語意展開)、去小數尾端之0; minNotional未給(undefined、null)為null', () => {
            let cases = [
                //[輸入, 正規化後之值]
                ['0.01', '0.01'],
                ['0.01000000', '0.01'],
                [' 0.5 ', '0.5'],
                ['5', '5'],
                ['10', '10'],
                ['1.00000000', '1'],
                ['+0.25', '0.25'],
                ['.5', '0.5'],
                ['5.', '5'],
                ['1e-8', '0.00000001'],
                ['2.5E-3', '0.0025'],
                ['1e2', '100'],
                [0.25, '0.25'],
                [5, '5'],
                [1e-7, '0.0000001'],
                [1e21, '1000000000000000000000'],
            ]
            for (let [v, e] of cases) {
                let r = cop.readSymbolRule({ tickSize: v, stepSize: v })
                assert.deepStrictEqual([valStr(r.tick), valStr(r.step), r.minNotional], [e, e, null], `輸入 ${show(v)}`)
            }
            assert.strictEqual(cop.readSymbolRule(RULE({ minNotional: undefined })).minNotional, null, 'minNotional undefined')
            assert.strictEqual(cop.readSymbolRule(RULE({ minNotional: null })).minNotional, null, 'minNotional null')
        })

        it('minNotional收非負之十進位(含0、字串、數字、指數形), 轉為十進位定點', () => {
            let cases = [['5', '5'], ['0', '0'], [0, '0'], ['0.5', '0.5'], [10, '10'], ['5e0', '5'], ['1.5', '1.5'], [' 7 ', '7'], ['1e-8', '0.00000001']]
            for (let [v, e] of cases) {
                let r = cop.readSymbolRule(RULE({ minNotional: v }))
                assert.strictEqual(valStr(r.minNotional), e, `輸入 ${show(v)}`)
            }
        })

        it('只讀 tickSize、stepSize、minNotional(其餘欄位忽略); 欄位之值只讀一次(檢測之值即使用之值)', () => {
            let r = cop.readSymbolRule({ tickSize: '0.5', stepSize: '2', minNotional: '5', foo: 'bar', symbol: 'ETHUSDT' })
            assert.deepStrictEqual([valStr(r.tick), valStr(r.step), valStr(r.minNotional)], ['0.5', '2', '5'])
            //讀兩次即不同值之存取器(三個欄位各一): 第一次為有效值, 其後為無效值; 被測物只讀一次, 故用到之值即檢測之值
            let reads = { tickSize: 0, stepSize: 0, minNotional: 0 }
            let vals = { tickSize: ['0.5', 'abc'], stepSize: ['2', 'abc'], minNotional: ['5', '-1'] }
            let o = {}
            for (let k of Object.keys(vals)) {
                Object.defineProperty(o, k, {
                    enumerable: true,
                    get() {
                        return vals[k][reads[k]++ === 0 ? 0 : 1]
                    },
                })
            }
            let r2 = cop.readSymbolRule(o)
            assert.deepStrictEqual([valStr(r2.tick), valStr(r2.step), valStr(r2.minNotional)], ['0.5', '2', '5'])
            assert.deepStrictEqual(reads, { tickSize: 1, stepSize: 1, minNotional: 1 }, '各欄位之讀取次數')
        })

    })

    describe('readSymbolRule: 無效(固定訊息、不回顯值)', () => {

        it('非物件(含陣列、函數、字串、數字、布林、已撤銷之Proxy、讀取即拋錯之存取器)⇒ invalid opt.symbolRule: must be an object', () => {
            let bad = [0, 5, 'abc', '', true, false, [], [{ tickSize: '1', stepSize: '1' }], () => 1, Symbol('x'), 1n, revoked(), NaN]
            for (let v of bad) {
                assertThrows(() => cop.readSymbolRule(v), 'invalid opt.symbolRule: must be an object', show(v))
            }
            //讀取即拋錯之存取器: 以固定訊息拒, 原錯(含其訊息)不外洩
            assertThrows(() => cop.readSymbolRule(throwing()), 'invalid opt.symbolRule: must be an object', 'getter')
        })

        it('tickSize、stepSize非正之十進位 ⇒ invalid opt.symbolRule.<欄>: must be a positive number(未給、0、負、非數字、十六進位、Infinity、溢位與下溢之指數、非字串非數字)', () => {
            let bad = [undefined, null, '', ' ', 0, '0', '0.000', -1, '-0.5', 'abc', 'SECRET-1', '0x10', '1,5', Infinity, -Infinity, NaN, '1e400', '1e-400', true, {}, [], [1], 1n, new Date(1)]
            for (let f of ['tickSize', 'stepSize']) {
                for (let v of bad) {
                    let o = RULE({ [f]: v })
                    assertThrows(() => cop.readSymbolRule(o), `invalid opt.symbolRule.${f}: must be a positive number`, `${f}=${show(v)}`)
                }
            }
            //tickSize與stepSize皆無效時先報tickSize(固定之判定順序)
            assertThrows(() => cop.readSymbolRule({ tickSize: 'x', stepSize: 'y' }), 'invalid opt.symbolRule.tickSize: must be a positive number', '兩者皆無效')
        })

        it('minNotional給了而非非負之十進位 ⇒ invalid opt.symbolRule.minNotional: must be a non-negative number(\'\'、負、非數字、十六進位、Infinity、非字串非數字皆拒)', () => {
            //'1e400'(上溢)與'1e-400'(非零字面值下溢為0)皆無效(isenum不分min或gt); '0'、0 為有效(見上)
            let bad = ['', ' ', -1, '-0.01', 'abc', 'SECRET-2', '0x10', Infinity, NaN, '1e400', '1e-400', true, false, {}, [], [1], 1n]
            for (let v of bad) {
                assertThrows(() => cop.readSymbolRule(RULE({ minNotional: v })), 'invalid opt.symbolRule.minNotional: must be a non-negative number', show(v))
            }
        })

    })

    describe('步長倍數之取位: 對獨立之有理數oracle', () => {

        //步長之固定集: 非10冪(0.5、0.25、5、2.5、0.05)、10冪、帶尾端0、極小
        let STEPS = ['0.5', '0.25', '5', '2.5', '0.05', '1', '10', '0.1', '0.01', '0.001', '0.00001', '0.00000001', '0.125', '25', '0.2', '3', '0.003']

        let rndDec = (rnd, maxInt, maxFrac) => {
            let ip = Math.floor(rnd() * maxInt)
            let fl = Math.floor(rnd() * (maxFrac + 1))
            let fp = ''
            for (let i = 0; i < fl; i++) {
                fp += String(Math.floor(rnd() * 10))
            }
            return fl > 0 ? `${ip}.${fp}` : String(ip)
        }

        it('calcFloorQtyStep(num, den, step): floor(num ÷ den ÷ step) × step, 以步長之小數位數格式化, 對oracle隨機4000組 + 固定界上案', () => {
            let rnd = mkRng(20261212)
            let nZero = 0
            for (let i = 0; i < 4000; i++) {
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                let num = rndDec(rnd, 100000, 8)
                let den = rndDec(rnd, 5000, 8)
                if (!(Number(den) > 0)) {
                    continue
                }
                let ex = stepFloor(num, den, step)
                let got = cop.calcFloorQtyStep(num, den, stepOf(step))
                assert.strictEqual(got, ex.str, `${num} ÷ ${den} step ${step}`)
                nZero += ex.k === 0n ? 1 : 0
            }
            //前提: 語料含取位後為0者與非0者
            assert.ok(nZero > 20 && nZero < 3900, `前提: 取位後為0之案數 ${nZero}`)
            //商恰落在步長上(不少1個步長): 0.75 ÷ 1 step 0.25 → 0.75; 10 ÷ 4 step 0.5 → 2.5; 25 ÷ 1 step 5 → 25; 8.70 ÷ 30 step 0.01 → 0.29(浮點之商為 0.28999…)
            let fixed = [['0.75', '1', '0.25', '0.75'], ['10', '4', '0.5', '2.5'], ['25', '1', '5', '25'], ['8.70', '30', '0.01', '0.29'], ['11.50', '10', '0.01', '1.15'], ['43.50', '10', '0.01', '4.35'], ['0.7', '1', '0.5', '0.5'], ['4.9', '1', '5', '0']]
            for (let [num, den, step, e] of fixed) {
                assert.strictEqual(cop.calcFloorQtyStep(num, den, stepOf(step)), e, `${num} ÷ ${den} step ${step}`)
            }
        })

        it('calcRoundStep(v, step): round(v ÷ step) × step, 恰為半數者進位, 對oracle隨機4000組 + 固定半數案', () => {
            let rnd = mkRng(777)
            let nZero = 0
            for (let i = 0; i < 4000; i++) {
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                //三成取不足1之小值(使大步長取位為0之案足夠), 其餘取大值
                let v = rnd() < 0.3 ? rndDec(rnd, 1, 9) : rndDec(rnd, 10000, 9)
                let ex = stepRound(v, step)
                assert.strictEqual(cop.calcRoundStep(v, stepOf(step)), ex.str, `${v} step ${step}`)
                nZero += ex.k === 0n ? 1 : 0
            }
            assert.ok(nZero > 5, `前提: 取位後為0之案數 ${nZero}`)
            //恰為半數者進位: 0.125 → step 0.25 為 0.5 步 → 0.25; 2.5 → step 5 為 0.5 步 → 5; 0.005 → step 0.01 → 0.01; 100.125 → step 0.25 → 100.25
            let half = [['0.125', '0.25', '0.25'], ['2.5', '5', '5'], ['0.005', '0.01', '0.01'], ['100.125', '0.25', '100.25'], ['0.0049', '0.01', '0.00'], ['0.124', '0.25', '0.00']]
            for (let [v, step, e] of half) {
                assert.strictEqual(cop.calcRoundStep(v, stepOf(step)), e, `${v} step ${step}`)
            }
        })

        it('calcProtectPriceStep(r, sign, num, den, step): round((1 + sign × r) × num ÷ den ÷ step) × step, 對oracle隨機4000組(正負號、num÷den之各種)', () => {
            let rnd = mkRng(31415)
            let nZero = 0
            for (let i = 0; i < 4000; i++) {
                let step = STEPS[Math.floor(rnd() * STEPS.length)]
                let r = rndDec(rnd, 1, 6)
                if (!(Number(r) > 0 && Number(r) < 0.25)) {
                    r = `0.0${1 + Math.floor(rnd() * 9)}${Math.floor(rnd() * 10)}`
                }
                let sgn = rnd() < 0.5 ? 1 : -1
                let num = rndDec(rnd, 100000, 8)
                let den = rnd() < 0.5 ? '1' : rndDec(rnd, 500, 8)
                if (!(Number(den) > 0)) {
                    continue
                }
                let ex = stepProtect(r, sgn, num, den, step)
                assert.strictEqual(cop.calcProtectPriceStep(r, sgn, num, den, stepOf(step)), ex.str, `r=${r} sgn=${sgn} ${num} ÷ ${den} step ${step}`)
                nZero += ex.k === 0n ? 1 : 0
            }
            assert.ok(nZero > 5, `前提: 取位後為0之案數 ${nZero}`)
        })

        it('步長為10^-d時與位數寫法逐位相同(calcFloorQty、calcProtectPrice), 對隨機3000組; 步長帶尾端0(0.0100)與去尾端0之寫法同', () => {
            let rnd = mkRng(99)
            for (let i = 0; i < 3000; i++) {
                let d = Math.floor(rnd() * 9)
                let step = d === 0 ? '1' : `0.${'0'.repeat(d - 1)}1`
                let num = rndDec(rnd, 100000, 8)
                let den = rndDec(rnd, 5000, 8)
                if (!(Number(den) > 0)) {
                    continue
                }
                assert.strictEqual(cop.calcFloorQtyStep(num, den, stepOf(step)), cop.calcFloorQty(num, den, d), `floor ${num} ÷ ${den} d=${d}`)
                let r = `0.0${1 + Math.floor(rnd() * 9)}${Math.floor(rnd() * 10)}`
                assert.strictEqual(cop.calcProtectPriceStep(r, 1, num, den, stepOf(step)), cop.calcProtectPrice(r, 1, num, den, d), `protect ${r} ${num} ÷ ${den} d=${d}`)
                assert.strictEqual(cop.calcProtectPriceStep(r, -1, num, den, stepOf(step)), cop.calcProtectPrice(r, -1, num, den, d), `protect- ${r} ${num} ÷ ${den} d=${d}`)
            }
            assert.strictEqual(valStr(cop.readSymbolRule({ tickSize: '0.0100', stepSize: '0.0100' }).step), '0.01')
        })

        it('位數逾浮點之有效位數、步長極小、數值極大者仍為十進位逐位(不經浮點)', () => {
            //10 ÷ 3 step 1e-20 → 3.33333333333333333333
            assert.strictEqual(cop.calcFloorQtyStep('10', '3', stepOf('1e-20')), '3.33333333333333333333')
            //1.0000000000000001 步長 1e-16 之取位(浮點無法表示之位數)
            assert.strictEqual(cop.calcRoundStep('1.00000000000000015', stepOf('1e-16')), '1.0000000000000002')
            //大值: 1e30 ÷ 3 step 0.5
            assert.strictEqual(cop.calcFloorQtyStep('1e30', '3', stepOf('0.5')), stepFloor('1e30', '3', '0.5').str)
        })

    })

    describe('decIsZero、isBelowMinNotional', () => {

        it('decIsZero: 以字串判定, 不經浮點(極小之非0值仍非0)', () => {
            for (let s of ['0', '0.0', '0.00', '000', '0.000000000000000000000000000000']) {
                assert.strictEqual(cop.decIsZero(s), true, s)
            }
            for (let s of ['1', '0.01', '10', '100.00', `0.${'0'.repeat(400)}1`, '0.0000000001']) {
                assert.strictEqual(cop.decIsZero(s), false, s.slice(0, 20))
            }
        })

        it('isBelowMinNotional(minNotional, 數量, 價格): 未給(null)為false; 積恰等於者不拒、少一個最小單位者拒; 對oracle隨機3000組', () => {
            let mnOf = (v) => cop.readSymbolRule(RULE({ minNotional: v })).minNotional
            assert.strictEqual(cop.isBelowMinNotional(null, '0.001', '1'), false)
            assert.strictEqual(cop.isBelowMinNotional(mnOf('5'), '0.5', '10'), false, '恰等於')
            assert.strictEqual(cop.isBelowMinNotional(mnOf('5.000000001'), '0.5', '10'), true, '多一個最小單位(1e-9)')
            assert.strictEqual(cop.isBelowMinNotional(mnOf('4.999999999'), '0.5', '10'), false, '少一個最小單位')
            assert.strictEqual(cop.isBelowMinNotional(mnOf('5'), '0.49', '10.2'), true, '4.998 < 5')
            assert.strictEqual(cop.isBelowMinNotional(mnOf('0'), '0.00000001', '0.00000001'), false, 'minNotional為0不拒')
            let rnd = mkRng(4242)
            let nBelow = 0
            for (let i = 0; i < 3000; i++) {
                let q = (Math.floor(rnd() * 100000) / 1000).toFixed(3)
                let p = (Math.floor(rnd() * 10000) / 100).toFixed(2)
                let mn = (Math.floor(rnd() * 1000000) / 100).toFixed(2)
                let e = belowNotional(mn, q, p)
                nBelow += e ? 1 : 0
                assert.strictEqual(cop.isBelowMinNotional(mnOf(mn), q, p), e, `${q} × ${p} vs ${mn}`)
            }
            assert.ok(nBelow > 300 && nBelow < 2700, `前提: 不足與足夠皆有: ${nBelow}`)
        })

    })

    describe('readOptDigits: 位數設定(給了symbolRule時可不給, 給了仍須有效)', () => {

        it('不必給(bNeed為false): 未給(undefined、null、\'\')回null(不是undefined); 給了須為0~100之有效整數, 無效即拒(固定訊息、不回顯值); 必給(bNeed為true): 未給亦拒', () => {
            let msg = 'invalid st.digPrice: must be an integer from 0 to 100'
            for (let v of [undefined, null, '']) {
                assert.strictEqual(cop.readOptDigits(v, 'st.digPrice', false), null, `未給 ${show(v)}`)
                assertThrows(() => cop.readOptDigits(v, 'st.digPrice', true), msg, `必給而未給 ${show(v)}`)
            }
            for (let [v, e] of [[0, 0], [2, 2], ['3', 3], [100, 100], ['3.0', 3]]) {
                assert.strictEqual(cop.readOptDigits(v, 'st.digPrice', false), e, `有效 ${show(v)}`)
                assert.strictEqual(cop.readOptDigits(v, 'st.digPrice', true), e, `有效(必給) ${show(v)}`)
            }
            for (let v of [-1, 101, 1.5, '3.5', 'abc', 'SECRET-DIG', '0x10', NaN, Infinity, true, {}, [], 1n]) {
                assertThrows(() => cop.readOptDigits(v, 'st.digPrice', false), msg, `給了而無效 ${show(v)}`)
                assertThrows(() => cop.readOptDigits(v, 'st.digPrice', true), msg, `給了而無效(必給) ${show(v)}`)
            }
        })

    })

    describe('calcContractQuantityStep: 合約依金額定量之步長版', () => {

        let q = (uTrade, price, step, opt) => ccq.calcContractQuantityStep(uTrade, price, stepOf(step), opt)

        it('對oracle隨機3000組(非10冪之步長): floor(uTrade ÷ 價格 ÷ 步長) × 步長; 取位後為0 ⇒ invalid quantity: must be greater than 0', () => {
            let rnd = mkRng(555)
            let nZero = 0
            for (let i = 0; i < 3000; i++) {
                let step = ['0.5', '0.25', '5', '0.001', '0.01', '1', '0.2'][Math.floor(rnd() * 7)]
                let uTrade = (Math.floor(rnd() * 5000000) / 100).toFixed(2)
                let price = (Math.floor(rnd() * 10000000) / 1000 + 0.001).toFixed(3)
                let ex = stepFloor(uTrade, price, step)
                if (ex.k === 0n) {
                    nZero++
                    assertThrows(() => q(uTrade, price, step), 'invalid quantity: must be greater than 0', `${uTrade}/${price} step ${step}`)
                    continue
                }
                assert.strictEqual(q(uTrade, price, step), ex.str, `${uTrade}/${price} step ${step}`)
            }
            assert.ok(nZero > 50 && nZero < 2900, `前提: 取位後為0之案數 ${nZero}`)
        })

        it('步長為10^-d、金額與價格至多8位小數時與calcContractQuantity(位數寫法)逐位相同(含quantityLow、notional之各組合), 隨機4000組', () => {
            let rnd = mkRng(8080)
            let nOk = 0
            for (let i = 0; i < 4000; i++) {
                let d = Math.floor(rnd() * 6)
                let step = d === 0 ? '1' : `0.${'0'.repeat(d - 1)}1`
                let uTrade = (Math.floor(rnd() * 100000000) / 100000).toFixed(5)
                let price = (Math.floor(rnd() * 100000) / 1000 + 0.5).toFixed(3)
                let opt = {}
                if (rnd() < 0.5) {
                    opt.quantityLow = String(Math.floor(rnd() * 3) / 10 ** d)
                }
                if (rnd() < 0.5) {
                    opt.notional = String(Math.floor(rnd() * 20))
                }
                let a = null
                let b = null
                try {
                    a = ccq.default(uTrade, price, d, opt)
                }
                catch (err) {
                    a = `ERR ${err.message}`
                }
                try {
                    b = q(uTrade, price, step, opt)
                }
                catch (err) {
                    b = `ERR ${err.message}`
                }
                assert.strictEqual(b, a, `${uTrade}/${price} d=${d} ${JSON.stringify(opt)}`)
                nOk += a.startsWith('ERR') ? 0 : 1
            }
            assert.ok(nOk > 500, `前提: 成功之案數 ${nOk}`)
        })

        it('st.notional之補1個步長(名義不足時)與補後仍不足之拒: 非10冪之步長', () => {
            //價格 30, 步長 0.5: uTrade 100 → floor(100/30/0.5) = 6 步 = 3.0, 名義 90 < 100(notional)? uTrade 須不小於notional, 故取 notional 95, uTrade 100 → 補1步 3.5 名義 105
            assert.strictEqual(q('100', '30', '0.5', { notional: '95' }), '3.5')
            assert.strictEqual(q('100', '30', '0.5', {}), '3.0', '未設notional不補(數量以步長之小數位數格式化)')
            assertThrows(() => q('90', '30', '0.5', { notional: '95' }), 'invalid uTrade: must not be less than notional', 'uTrade小於notional')
            //quantityLow
            assertThrows(() => q('100', '30', '0.5', { quantityLow: '3.5' }), 'invalid quantity: must not be less than quantityLow', 'quantityLow')
            assert.strictEqual(q('100', '30', '0.5', { quantityLow: '3' }), '3.0', 'quantityLow恰等於')
        })

        it('補1個步長後名義仍不足即拒(防呆, 不送必被拒之單): uTrade之浮點值不小於notional而十進位精確值小於notional, 價格極小使補1步仍不足', () => {
            //uTrade 10.0000000000000019 與 notional 10.000000000000002 之浮點值相同(浮點之uTrade檢測通過), 精確值 uTrade 較小;
            //價格 1e-20、步長 1: 步數 = floor(uTrade ÷ 價格) 後補1步之名義 = uTrade + 小於1e-20, 仍小於 notional(差約1e-16)
            let [u, p, n] = ['10.0000000000000019', '1e-20', '10.000000000000002']
            assert.ok(Number(u) >= Number(n) && cop.decGt(cop.decOf(n), cop.decOf(u)), '前提: 浮點判定通過而精確值小於notional')
            assertThrows(() => q(u, p, '1', { notional: n }), 'invalid quantity: price times quantity must not be less than notional', '補1步後仍不足')
            //對照: 價格正常時補1步後名義必大於uTrade, 照常補量
            assert.strictEqual(q(u, '3', '1', { notional: n }), '4')
        })

        it('uTrade、price須為大於0之有效數字(同calcContractQuantity)', () => {
            for (let v of ['0', -1, 'abc', '0x10', Infinity, undefined, null, '']) {
                assertThrows(() => q(v, '30', '0.5'), 'invalid uTrade: must be a positive number', `uTrade ${show(v)}`)
                assertThrows(() => q('100', v, '0.5'), 'invalid price: must be a positive number', `price ${show(v)}`)
            }
        })

    })

    describe('getSymbolRuleFromContractInfor: 由商品資訊轉出symbolRule(純函數)', () => {

        let symb = () => ({
            symbol: 'ETHUSDT',
            filters: [
                { filterType: 'PRICE_FILTER', minPrice: '39.86', maxPrice: '306177', tickSize: '0.01' },
                { filterType: 'LOT_SIZE', stepSize: '0.001', maxQty: '10000', minQty: '0.001' },
                { filterType: 'MARKET_LOT_SIZE', stepSize: '0.005', minQty: '0.005', maxQty: '1000' },
                { filterType: 'MIN_NOTIONAL', notional: '20' },
            ],
        })

        it('tickSize取PRICE_FILTER、stepSize取MARKET_LOT_SIZE(市價單; 不取LOT_SIZE)、minNotional取MIN_NOTIONAL.notional; 值原樣(字串不經浮點), 且可被readSymbolRule接受', () => {
            let r = ccu.getSymbolRuleFromContractInfor(symb())
            assert.deepStrictEqual(r, { tickSize: '0.01', stepSize: '0.005', minNotional: '20' })
            let rule = cop.readSymbolRule(r)
            assert.deepStrictEqual([valStr(rule.tick), valStr(rule.step), valStr(rule.minNotional)], ['0.01', '0.005', '20'])
            //原樣: 帶尾端0與極小值之字串不被改寫
            let s2 = symb()
            s2.filters[0].tickSize = '0.01000000'
            s2.filters[2].stepSize = '1e-8'
            assert.deepStrictEqual(ccu.getSymbolRuleFromContractInfor(s2), { tickSize: '0.01000000', stepSize: '1e-8', minNotional: '20' })
        })

        it('依filterType取(不依位置): 前置不相關之filter、4個filter之全部24種排列皆得同一結果', () => {
            let permute = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => permute([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])))
            let all = permute(symb().filters)
            assert.strictEqual(all.length, 24)
            //前提: 三個被取用之filter皆曾不在首位, 且各filter之該欄值不同(取錯filter即得不同之值)
            for (let t of ['PRICE_FILTER', 'MARKET_LOT_SIZE', 'MIN_NOTIONAL']) {
                assert.ok(all.some((fs) => fs[0].filterType !== t), `前提: ${t}曾不在首位`)
            }
            for (let fs of all) {
                let s = { symbol: 'ETHUSDT', filters: [{ filterType: 'PERCENT_PRICE', multiplierUp: '1.05', tickSize: '9', stepSize: '9', notional: '9' }, ...fs] }
                assert.deepStrictEqual(ccu.getSymbolRuleFromContractInfor(s), { tickSize: '0.01', stepSize: '0.005', minNotional: '20' }, JSON.stringify(fs.map((f) => f.filterType)))
            }
        })

        it('缺filter或欄位無效即拋(固定訊息、不回顯值), 不改取其他filter', () => {
            assertThrows(() => ccu.getSymbolRuleFromContractInfor({}), 'invalid symb.filters: must be a non-empty array', '無filters')
            assertThrows(() => ccu.getSymbolRuleFromContractInfor({ filters: [] }), 'invalid symb.filters: must be a non-empty array', '空filters')
            let drop = (t) => {
                let s = symb()
                s.filters = s.filters.filter((f) => f.filterType !== t)
                return s
            }
            assertThrows(() => ccu.getSymbolRuleFromContractInfor(drop('PRICE_FILTER')), 'invalid symb.filters.PRICE_FILTER.tickSize: must be a positive number', '缺PRICE_FILTER')
            assertThrows(() => ccu.getSymbolRuleFromContractInfor(drop('MARKET_LOT_SIZE')), 'invalid symb.filters.MARKET_LOT_SIZE.stepSize: must be a positive number', '缺MARKET_LOT_SIZE(不改取LOT_SIZE)')
            assertThrows(() => ccu.getSymbolRuleFromContractInfor(drop('MIN_NOTIONAL')), 'invalid symb.filters.MIN_NOTIONAL.notional: must be a non-negative number', '缺MIN_NOTIONAL')
            for (let v of ['0', '-1', 'abc', 'SECRET-3', '0x10', '', null, undefined, Infinity]) {
                let s = symb()
                s.filters[0].tickSize = v
                assertThrows(() => ccu.getSymbolRuleFromContractInfor(s), 'invalid symb.filters.PRICE_FILTER.tickSize: must be a positive number', `tickSize ${show(v)}`)
                s = symb()
                s.filters[2].stepSize = v
                assertThrows(() => ccu.getSymbolRuleFromContractInfor(s), 'invalid symb.filters.MARKET_LOT_SIZE.stepSize: must be a positive number', `stepSize ${show(v)}`)
            }
            for (let v of ['-1', 'abc', '0x10', '', null, undefined]) {
                let s = symb()
                s.filters[3].notional = v
                assertThrows(() => ccu.getSymbolRuleFromContractInfor(s), 'invalid symb.filters.MIN_NOTIONAL.notional: must be a non-negative number', `notional ${show(v)}`)
            }
        })

    })
})
