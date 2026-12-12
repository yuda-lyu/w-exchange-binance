//獨立之十進位oracle(不引用src): 以有理數(BigInt分子分母, 約分)計算「步長之整數倍」之取位, 供symbolRule(步長倍數, R-ORDERPARAM-08)之測試對拍
//與被測物(src/checkOrderParams.mjs之decDivInt等, 以十進位定點相乘後整數除法)為不同之拆法: 此處先轉有理數、約分、以有理數除法求步數, 再由有理數之值格式化
//輸入皆為一般十進位字串(可帶正負號、小數點、指數), 輸出為字串


let gcd = (a, b) => {
    while (b !== 0n) {
        let t = a % b
        a = b
        b = t
    }
    return a
}


//有理數 n/d, d > 0, 約分
let rat = (n, d = 1n) => {
    let g = gcd(n < 0n ? -n : n, d)
    if (g === 0n) {
        g = 1n
    }
    return { n: n / g, d: d / g }
}
let mul = (a, b) => rat(a.n * b.n, a.d * b.d)
let div = (a, b) => rat(a.n * b.d, a.d * b.n)


//十進位字串(一般寫法、正負號、指數形)轉有理數: 尾數之全部數字為分子, 小數位數與指數決定10之冪
let ratOf = (str) => {
    let t = String(str).trim()
    let m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t)
    if (m === null || (m[2] === '' && (m[3] === undefined || m[3] === ''))) {
        throw new Error(`oracle: not a decimal`)
    }
    let digits = BigInt((m[2] || '') + (m[3] || '') || '0')
    let e = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] || '').length
    let n = m[1] === '-' ? -digits : digits
    return e >= 0 ? rat(n * 10n ** BigInt(e)) : rat(n, 10n ** BigInt(-e))
}


//floor(x)、四捨五入(恰為半數者進位), x >= 0
let floorR = (x) => x.n / x.d
let halfUpR = (x) => (2n * x.n + x.d) / (2n * x.d)


//步長之小數位數(去尾端0後): 最小之s使 step × 10^s 為整數
let scaleOf = (step) => {
    for (let s = 0; s < 1000; s++) {
        if ((step.n * 10n ** BigInt(s)) % step.d === 0n) {
            return s
        }
    }
    throw new Error(`oracle: step has no finite decimal`)
}


//步數k乘步長之值, 以步長之小數位數格式化
let fmtK = (k, step) => {
    let s = scaleOf(step)
    let v = (k * step.n * 10n ** BigInt(s)) / step.d //步長 × 10^s 為整數, 故整除
    let t = v.toString().padStart(s + 1, '0')
    return s > 0 ? `${t.slice(0, t.length - s)}.${t.slice(t.length - s)}` : t
}


//步數k對應之值是否為0(以步數判定, 不以字串)
//數量: floor(num ÷ den ÷ step) × step
let stepFloor = (num, den, step) => {
    let st = ratOf(step)
    let k = floorR(div(div(ratOf(num), ratOf(den)), st))
    return { k, str: fmtK(k, st) }
}


//價格: round(v ÷ step) × step
let stepRound = (v, step) => {
    let st = ratOf(step)
    let k = halfUpR(div(ratOf(v), st))
    return { k, str: fmtK(k, st) }
}


//止盈止損價: round((1 + sgn × r) × num ÷ den ÷ step) × step
let stepProtect = (r, sgn, num, den, step) => {
    let st = ratOf(step)
    let f = ratOf(r)
    let one = rat(1n)
    let factor = rat(one.n * f.d + BigInt(sgn) * f.n, f.d)
    let k = halfUpR(div(div(mul(factor, ratOf(num)), ratOf(den)), st))
    return { k, str: fmtK(k, st) }
}


//數量 × 價格 < minNotional
let belowNotional = (minNotional, qty, price) => {
    let a = ratOf(minNotional)
    let b = mul(ratOf(qty), ratOf(price))
    return a.n * b.d > b.n * a.d
}


export { ratOf, scaleOf, fmtK, stepFloor, stepRound, stepProtect, belowNotional }
