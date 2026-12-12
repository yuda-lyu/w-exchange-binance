import assert from 'assert'
import dig from 'wsemi/src/dig.mjs'
import { DIG_MAX, DIG_MIN, checkDigits, readOptNum, toPlainNum } from '../src/checkOrderParams.mjs'
//十進位定點之函數(R-ORDERPARAM-07)以命名空間取得: 修前版無此匯出時各案以斷言失敗呈現, 不使整檔載入失敗
import * as cop from '../src/checkOrderParams.mjs'


//下單參數之判定(R-ORDERPARAM)之共用函數: 位數0~100、選填數值(未給為undefined、null、'')、送單數值之十進位展開
describe('下單參數之判定 checkOrderParams (不連網)', function() {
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

    //oracle: 與被測物不同之拆法(先切指數再切小數點), 以BigInt之整數與小數位數求一般十進位字串
    let oraclePlain = (t) => {
        let sign = ''
        if (t[0] === '+' || t[0] === '-') {
            sign = t[0] === '-' ? '-' : ''
            t = t.slice(1)
        }
        let ie = t.search(/[eE]/)
        let mant = ie >= 0 ? t.slice(0, ie) : t
        let ex = ie >= 0 ? parseInt(t.slice(ie + 1), 10) : 0
        let id = mant.indexOf('.')
        let ip = id >= 0 ? mant.slice(0, id) : mant
        let fp = id >= 0 ? mant.slice(id + 1) : ''
        let M = BigInt(`${ip}${fp}` || '0')
        let scale = fp.length - ex
        if (scale <= 0) {
            return sign + (M * 10n ** BigInt(-scale)).toString()
        }
        let s = M.toString().padStart(scale + 1, '0')
        return `${sign}${s.slice(0, -scale)}.${s.slice(-scale)}`
    }

    let RE_PLAIN = /^\d+(\.\d+)?$/

    it('位數: 有效整數(數字或數字字串)且0~100即回轉換值; 範圍與本套件getContractRule相同', () => {
        assert.deepStrictEqual([DIG_MIN, DIG_MAX], [0, 100])
        for (let [v, e] of [[0, 0], [100, 100], ['0', 0], ['100', 100], [' 8 ', 8], ['8.0', 8], ['1.5e1', 15], [3, 3], ['+3', 3]]) {
            assert.strictEqual(checkDigits(v, 'st.x'), e, show(v))
        }
    })

    it('位數: 無效(Infinity、十六進位、逾100、負數、小數、非數字、包裝物件、BigInt等)即拋固定訊息, 不回顯值', () => {
        for (let v of [Infinity, -Infinity, NaN, '0x10', '0b11', '0o7', 'Infinity', 101, 150, '101', -1, '-1', 1.5, '3.5', '1e400', '', ' ', 'abc', null, undefined, true, false, [], [3], {}, Object(3), 3n, () => 3]) {
            assert.throws(() => checkDigits(v, 'st.digPrice'), { message: 'invalid st.digPrice: must be an integer from 0 to 100' }, show(v))
        }
    })

    it('選填數值: 未給(undefined、null、空字串)回null; 有效數字(含0、負數、數字字串)回轉換值', () => {
        for (let v of [undefined, null, '']) {
            assert.strictEqual(readOptNum(v, 'st.notional'), null, show(v))
        }
        for (let [v, e] of [[20, 20], ['20', 20], [' 20 ', 20], ['2e1', 20], ['+20', 20], [0, 0], [-1, -1], ['0.001', 0.001]]) {
            assert.strictEqual(readOptNum(v, 'st.notional'), e, show(v))
        }
    })

    it('選填數值: 給了而非有效數字即拋固定訊息, 不視為未給', () => {
        for (let v of ['0x10', 'abc', ' ', Infinity, -Infinity, NaN, '1e400', 'Infinity', true, false, {}, [], [20], Object(20), 20n]) {
            assert.throws(() => readOptNum(v, 'st.notional'), { message: 'invalid st.notional: must be a valid number' }, show(v))
        }
    })

    it('送單數值: 一般十進位寫法之字串去頭尾空白後原樣、數字原值(送出內容與輸入相同)', () => {
        for (let v of ['0.007', '0.0070', '2900', '2900.50', '00012', '1']) {
            assert.strictEqual(toPlainNum(v), v, show(v))
            assert.strictEqual(toPlainNum(` ${v}\t`), v, `空白 ${show(v)}`)
        }
        for (let v of [0.007, 2900, 2900.5, 1e-6, 123456789.125, 1e20]) {
            assert.strictEqual(toPlainNum(v), v, show(v))
        }
    })

    it('送單數值: 正號、科學記號、省略整數或小數部分者展開為一般十進位(值不變, 不經浮點)', () => {
        let cases = [
            ['+0.007', '0.007'],
            ['7e-3', '0.007'],
            ['0.7E-2', '0.007'],
            ['.007', '0.007'],
            ['2900.', '2900'],
            ['2.9e3', '2900'],
            ['29e2', '2900'],
            ['+2900', '2900'],
            ['1.500e1', '15.00'],
            ['0.0001e4', '1'],
            ['1.5e-7', '0.00000015'],
            ['123456789012345678901234567890e-25', '12345.6789012345678901234567890'],
        ]
        for (let [v, e] of cases) {
            assert.strictEqual(toPlainNum(v), e, show(v))
        }
        for (let [v, e] of [[5e-7, '0.0000005'], [1.5e-7, '0.00000015'], [1e21, '1000000000000000000000'], [1.25e22, '12500000000000000000000']]) {
            assert.strictEqual(toPlainNum(v), e, show(v))
        }
    })

    it('送單數值: 負號保留(輸入為isenum所收之有效數字, 含負數; 展開後值不變)', () => {
        //JSDoc: 帶正負號者展開為一般十進位字串, 值與輸入相同(套件內之呼叫端只傳大於0者, 此為函數本身之契約)
        let cases = [
            ['-0.007', '-0.007'],
            ['-7e-3', '-0.007'],
            [' -1.5e-7 ', '-0.00000015'],
            ['-2.9e3', '-2900'],
            ['-.5', '-0.5'],
            [-5e-7, '-0.0000005'],
            [-1.5, '-1.5'],
        ]
        for (let [v, e] of cases) {
            assert.strictEqual(toPlainNum(v), e, show(v))
            assert.strictEqual(Number(toPlainNum(v)), Number(String(v).trim()), `值不變 ${show(v)}`)
        }
    })

    it('送單數值: 隨機寫法(固定種子)之字串與數字, 結果為一般十進位且等於獨立oracle', () => {
        let rng = mkRng(1095)
        let pick = (arr) => arr[Math.floor(rng() * arr.length)]
        let digits = (n) => Array.from({ length: n }, () => String(Math.floor(rng() * 10))).join('')
        let nPlain = 0
        let nExpand = 0
        let nChecked = 0
        while (nChecked < 4000) {
            let ip = pick(['', digits(1), digits(3), `0${digits(2)}`, '0'])
            let fr = pick(['', '.', `.${digits(1)}`, `.${digits(4)}`, `.${digits(2)}0`])
            let ex = pick(['', '', `e${pick(['', '+', '-'])}${Math.floor(rng() * 25)}`, `E-0${Math.floor(rng() * 9)}`])
            let s = `${pick(['', '+'])}${ip}${fr}${ex}`
            let t = s.trim()
            if (!/\d/.test(ip + fr) || !(Number(t) > 0)) {
                continue
            }
            let w = `${pick(['', ' ', '\t'])}${s}${pick(['', ' ', '\n'])}`
            let r = toPlainNum(w)
            if (RE_PLAIN.test(t)) {
                nPlain++
                assert.strictEqual(r, t, `plain ${show(w)}`)
            }
            else {
                nExpand++
                assert.strictEqual(r, oraclePlain(t), `expand ${show(w)}`)
            }
            assert.ok(RE_PLAIN.test(r), `一般十進位 ${show(w)}`)
            assert.strictEqual(Number(r), Number(t), `值不變 ${show(w)}`)
            nChecked++
        }
        //前提: 兩類皆有足量之案, 否則換種子
        assert.ok(nPlain >= 300 && nExpand >= 1500, `案數不足: plain ${nPlain}, expand ${nExpand}`)

        //數字: 跨數量級
        let nNumExpand = 0
        for (let i = 0; i < 3000; i++) {
            let n = Number(`${1 + Math.floor(rng() * 9)}.${digits(4)}e${Math.floor(rng() * 45) - 20}`)
            let r = toPlainNum(n)
            if (RE_PLAIN.test(String(n))) {
                assert.ok(r === n, `number plain ${n}`)
            }
            else {
                nNumExpand++
                assert.strictEqual(r, oraclePlain(String(n)), `number expand ${n}`)
                assert.strictEqual(Number(r), n, `number value ${n}`)
            }
        }
        assert.ok(nNumExpand >= 300, `指數形之數字不足: ${nNumExpand}`)
    })

    //十進位定點(R-ORDERPARAM-07)之獨立oracle: 一般十進位字串 → 有理數[分子, 分母](BigInt)
    let ratOf = (str) => {
        let [a, b = ''] = str.split('.')
        return [BigInt(a + b), 10n ** BigInt(b.length)]
    }
    let ratDiv = ([n1, q1], [n2, q2]) => [n1 * q2, q1 * n2]
    let ratMul = ([n1, q1], [n2, q2]) => [n1 * n2, q1 * q2]
    let rat1pm = ([n, q], sgn) => [q + BigInt(sgn) * n, q]
    //x × 10^d 之截位與四捨五入(恰為半數者進位)
    let floorK = ([n, q], d) => n * 10n ** BigInt(d) / q
    let roundK = ([n, q], d) => (n * 10n ** BigInt(d) * 2n + q) / (q * 2n)
    let fmtK = (k, d) => {
        let s = k.toString().padStart(d + 1, '0')
        return d > 0 ? `${s.slice(0, -d)}.${s.slice(-d)}` : s
    }
    //一般十進位字串之整數k(小數恰d位), 供比對修前輸出
    let kOf = (s, d) => {
        let [a, b = ''] = s.split('.')
        return BigInt(a + b.padEnd(d, '0'))
    }

    it('十進位定點: decOf(移自calcContractUnitsQuantity, 行為不變)、decMul、decAdd1、decGt、decStr、DEC_ONE之定值', () => {
        let cases = [
            ['0.0500', { m: 500n, s: 4 }],
            [5, { m: 5n, s: 0 }],
            [0.1, { m: 1n, s: 1 }],
            [1e-7, { m: 1n, s: 7 }],
            ['1.5e+21', { m: 1500000000000000000000n, s: 0 }],
            ['12e-3', { m: 12n, s: 3 }],
            //指數使小數位數恰為0與恰為-1者: s一律為非負整數(-1者正規化為s=0)
            ['1.5e+1', { m: 15n, s: 0 }],
            ['1e+1', { m: 10n, s: 0 }],
        ]
        for (let [v, e] of cases) {
            assert.deepStrictEqual(cop.decOf(v), e, show(v))
        }
        for (let v of ['-1', ' 1', '.5', '+5', 'abc', '', '1E3']) {
            assert.throws(() => cop.decOf(v), { message: 'invalid number: must be a non-negative finite decimal' }, show(v))
        }
        assert.deepStrictEqual(cop.decMul(cop.decOf('1.5'), cop.decOf('0.2')), { m: 30n, s: 2 })
        //1 + sign × a: 預設sign為1(即a + 1)
        assert.deepStrictEqual(cop.decAdd1(cop.decOf('0.04')), { m: 104n, s: 2 })
        assert.deepStrictEqual(cop.decAdd1(cop.decOf('0.04'), 1), { m: 104n, s: 2 })
        assert.deepStrictEqual(cop.decAdd1(cop.decOf('0.04'), -1), { m: 96n, s: 2 })
        assert.deepStrictEqual([cop.decGt(cop.decOf('1.10'), cop.decOf('1.1')), cop.decGt(cop.decOf('1.11'), cop.decOf('1.1')), cop.decGt(cop.decOf('1.1'), cop.decOf('1.11'))], [false, true, false])
        assert.deepStrictEqual(cop.DEC_ONE, { m: 1n, s: 0 })
        for (let [k, d, e] of [[0n, 0, '0'], [7n, 0, '7'], [5n, 3, '0.005'], [12345n, 2, '123.45'], [100n, 2, '1.00'], [0n, 2, '0.00'], [1n, 20, `0.${'0'.repeat(19)}1`]]) {
            assert.strictEqual(cop.decStr(k, d), e, `${k} ${d}`)
        }
    })

    it('十進位定點: decDivInt之截位與四捨五入對獨立oracle(固定種子隨機, 含恰落在步長上與恰為半數者); 除數為0拋RangeError', () => {
        let rng = mkRng(1106)
        let ri = (a, b) => a + Math.floor(rng() * (b - a + 1))
        let numStr = (ni, nf) => {
            let ip = String(ri(0, 10 ** ni - 1))
            let fp = Array.from({ length: nf }, () => String(ri(0, 9))).join('')
            return nf > 0 ? `${ip}.${fp}` : ip
        }
        let nOnStep = 0
        let nHalf = 0
        let nChecked = 0
        for (let i = 0; i < 6000; i++) {
            let d = ri(0, 10)
            let b = numStr(ri(0, 6), ri(0, 9))
            if (ratOf(b)[0] === 0n) {
                continue
            }
            let a = null
            let kind = ri(0, 2)
            let [bn, bq] = ratOf(b)
            let sb = String(bq).length - 1
            if (kind === 0) {
                a = numStr(ri(0, 7), ri(0, 9))
            }
            else if (kind === 1) {
                //恰落在步長上: a ÷ b = K ÷ 10^d
                a = fmtK(bn * BigInt(ri(0, 99999)), sb + d)
            }
            else {
                //恰為半數: a ÷ b = (2K + 1) ÷ (2 × 10^d)
                a = fmtK(bn * BigInt(2 * ri(0, 99999) + 1) * 5n, sb + d + 1)
            }
            let x = ratDiv(ratOf(a), ratOf(b))
            if ((x[0] * 10n ** BigInt(d)) % x[1] === 0n) {
                nOnStep++
            }
            if ((x[0] * 10n ** BigInt(d) * 2n) % x[1] === 0n && (x[0] * 10n ** BigInt(d)) % x[1] !== 0n) {
                nHalf++
            }
            assert.strictEqual(cop.decDivInt(cop.decOf(a), cop.decOf(b), d, false), floorK(x, d), `floor ${a}/${b} d=${d}`)
            assert.strictEqual(cop.decDivInt(cop.decOf(a), cop.decOf(b), d, true), roundK(x, d), `round ${a}/${b} d=${d}`)
            nChecked++
        }
        //前提: 恰落在步長上與恰為半數者皆有足量, 否則換種子
        assert.ok(nChecked >= 5000 && nOnStep >= 1000 && nHalf >= 1000, `案數不足: ${nChecked} ${nOnStep} ${nHalf}`)
        //半數進位、未達半數捨去
        assert.deepStrictEqual([cop.decDivInt(cop.decOf('0.125'), cop.DEC_ONE, 2, true), cop.decDivInt(cop.decOf('0.124999'), cop.DEC_ONE, 2, true), cop.decDivInt(cop.decOf('0.129'), cop.DEC_ONE, 2, false)], [13n, 12n, 12n])
        //未給bHalfUp者為向下取整(0.29取1位: 截位2、四捨五入3)
        assert.deepStrictEqual([cop.decDivInt(cop.decOf('0.29'), cop.DEC_ONE, 1), cop.decDivInt(cop.decOf('0.29'), cop.DEC_ONE, 1, true)], [2n, 3n])
        assert.throws(() => cop.decDivInt(cop.decOf('1'), cop.decOf('0'), 2, false), RangeError)
        assert.throws(() => cop.decDivInt(cop.decOf('1'), cop.decOf('0.00'), 2, true), RangeError)
    })

    it('送單之數量calcFloorQty與止盈止損價calcProtectPrice: 對獨立oracle; 修前浮點寫法只在恰落在步長或恰為半數者不同, 且差恰為1個步長或跳動(固定種子隨機)', () => {
        let rng = mkRng(61106)
        let ri = (a, b) => a + Math.floor(rng() * (b - a + 1))
        let nDiffQ = 0
        let nDiffP = 0
        for (let i = 0; i < 6000; i++) {
            //現貨限價之數量: uTrade(2位) ÷ price(dp位), 截位至dq位; 半數之案構造為商恰落在步長上
            let dp = ri(0, 4)
            let dq = ri(0, 8)
            let price = fmtK(BigInt(ri(1, 9999999)), dp)
            let uTrade = null
            if (ri(0, 1) === 0) {
                uTrade = fmtK(BigInt(ri(600, 500000)), 2)
            }
            else {
                //商恰落在步長上: uTrade = price × K ÷ 10^dq, 取2位小數內可表者
                let [pn, pq] = ratOf(price)
                let K = BigInt(ri(1, 99999))
                let num = pn * K * 100n
                let den = pq * 10n ** BigInt(dq)
                if (num % den !== 0n || num / den < 600n) {
                    continue
                }
                uTrade = fmtK(num / den, 2)
            }
            let e = fmtK(floorK(ratDiv(ratOf(uTrade), ratOf(price)), dq), dq)
            assert.strictEqual(cop.calcFloorQty(uTrade, price, dq), e, `qty ${uTrade}/${price} d=${dq}`)
            let old = dig(Math.floor(Number(uTrade) / Number(price) * (10 ** dq)) / (10 ** dq), dq)
            if (old !== e) {
                nDiffQ++
                let x = ratDiv(ratOf(uTrade), ratOf(price))
                assert.ok((x[0] * 10n ** BigInt(dq)) % x[1] === 0n, `修前之差異限於恰落在步長上: ${uTrade}/${price} d=${dq}`)
                assert.strictEqual(kOf(e, dq) - kOf(old, dq), 1n, `差恰1個步長: ${uTrade}/${price} d=${dq}`)
            }

            //止盈止損價: (1 ± r) × p, 四捨五入至dp位
            let r = ri(1, 249) / 1000
            let sgn = ri(0, 1) === 0 ? 1 : -1
            let p = fmtK(BigInt(ri(1, 9999999)), ri(0, 4))
            let ep = fmtK(roundK(ratMul(rat1pm(ratOf(String(r)), sgn), ratOf(p)), dp), dp)
            assert.strictEqual(cop.calcProtectPrice(r, sgn, p, 1, dp), ep, `price ${r} ${sgn} ${p} d=${dp}`)
            let oldp = dig((1 + sgn * r) * Number(p), dp)
            if (oldp !== ep) {
                nDiffP++
                let x = ratMul(rat1pm(ratOf(String(r)), sgn), ratOf(p))
                assert.ok((x[0] * 10n ** BigInt(dp) * 2n) % x[1] === 0n, `修前之差異限於恰為半數: ${r} ${sgn} ${p} d=${dp}`)
                assert.strictEqual(kOf(ep, dp) - kOf(oldp, dp), 1n, `差恰1個跳動: ${r} ${sgn} ${p} d=${dp}`)
            }
        }
        //鑑別前提: 修前寫法確有不同者(否則本案分不出十進位與浮點)
        assert.ok(nDiffQ >= 20 && nDiffP >= 5, `修前不同者不足: qty ${nDiffQ}, price ${nDiffP}`)

        //非一般十進位寫法之輸入先展開; 除數經展開後為0拋RangeError
        assert.deepStrictEqual([cop.calcFloorQty('2.9e-1', 1, 2), cop.calcFloorQty(' +0.29 ', '1', 2), cop.calcFloorQty('.29', 1, 4), cop.calcFloorQty(10, 3, 20)], ['0.29', '0.29', '0.2900', `3.${'3'.repeat(20)}`])
        assert.deepStrictEqual([cop.calcProtectPrice(1e-7, 1, '1e3', 1, 8), cop.calcProtectPrice(0.04, 1, 3000, 1, 0), cop.calcProtectPrice(0.001, 1, '210.00000000', '2.00000000', 2), cop.calcProtectPrice(0.005, -1, '306', '2', 2)], ['1000.00010000', '3120', '105.11', '152.24'])
        assert.throws(() => cop.calcFloorQty(10, '0.00', 2), RangeError)
    })

})
