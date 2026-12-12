import assert from 'assert'
import { DIG_MAX, DIG_MIN, checkDigits, readOptNum, toPlainNum } from '../src/checkOrderParams.mjs'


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

})
