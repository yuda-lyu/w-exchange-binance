// SDK 升版對拍用(規則 R-SDK): 比對兩份 runScenarios.mjs 之輸出(或 runSuite.mjs 之請求紀錄 JSONL), 比請求(含標頭原序列)、
// 回應、函數回傳與錯誤. 用法:
//   node cmpRuns.mjs <A.json> <B.json> [--show N]            兩棵樹之情境輸出互比(差異時離開碼 1)
//   node cmpRuns.mjs --suite <A.jsonl> <B.jsonl> [--show N]  套件全跑之請求紀錄互比(以假伺服器情境 sid 分組)
//   node cmpRuns.mjs --selfcheck <A.json>                    以植入之變異驗比對器本身(須全部通過, 否則離開碼 2)
//   node cmpRuns.mjs --summary <A.json>                      列各情境之成敗與請求數(確認情境確實走到預期路徑)
// 正規化只有三項, 其餘逐字比:
//   ①約 13 位之毫秒時間(落於該檔首個簽章時戳前後 1 日內)與 ISO 時間字串(前後 36 小時內)→占位(隨執行時刻而變);
//   ②query 之 timestamp、signature 值→占位(簽章另以 sigOk 驗證, sigOk 不符即為差異);
//   ③標頭 user-agent 之 @binance/<套件>/<版> 之版號→占位, 並分別列出各側版號供核對. 套件名、其餘標頭、標頭次序皆逐字比.
// 不偵測(依設計): 毫秒時間與 timestamp 之具體數值.
import fs from 'node:fs'


let args = process.argv.slice(2)
let flag = (k) => args.includes(k)
let opt = (k, d) => {
    let i = args.indexOf(k)
    return i >= 0 ? args[i + 1] : d
}
let showN = Number(opt('--show', '6'))
let files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--show')

let load = (f, suite) => {
    if (suite) {
        let recs = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
        let groups = new Map()
        for (let r of recs) {
            let sid = String(r.headers['x-mbx-apikey'] || '').split(':')[1] || '?'
            if (!groups.has(sid)) {
                groups.set(sid, { name: sid, result: null, recs: [] })
            }
            groups.get(sid).recs.push(r)
        }
        return { meta: { label: f, versions: null }, scenarios: [...groups.values()] }
    }
    let j = JSON.parse(fs.readFileSync(f, 'utf8'))
    return { meta: { label: j.label, versions: j.versions, nested: j.nested, blocked: j.blocked }, scenarios: j.scenarios }
}

let nowOf = (d) => {
    for (let s of d.scenarios) {
        for (let r of s.recs) {
            let t = new URL(r.url, 'http://x').searchParams.get('timestamp')
            if (t && /^\d{13}$/.test(t)) {
                return Number(t)
            }
        }
    }
    return Date.now()
}

let mkNorm = (nowEst) => {
    let uaVers = new Map()
    let normText = (s) => {
        if (typeof s !== 'string') {
            return s
        }
        return s
            .replace(/(?<!\d)1[78]\d{11}(?!\d)/g, (m) => (Math.abs(Number(m) - nowEst) <= 86400000 ? '<ms>' : m))
            //本套件自產之委託單號 me-<毫秒>-<genID(8)>, 其隨機 8 碼每次不同; 只遮此一形狀(前綴、毫秒位置、碼長與字元集皆須吻合), 其餘單號原樣比對
            .replace(/\bme-<ms>-[0-9A-Za-z]{8}\b/g, 'me-<ms>-<rnd8>')
            //測試自身以 process.pid 組之編號 rt-<pid>-...(api-binaFakeRespTime), 各次執行之 pid 不同; 只遮此前綴, 其後之字樣照比
            .replace(/\brt-\d{1,8}-/g, 'rt-<pid>-')
            .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z?/g, (m) => {
                let t = Date.parse(m.endsWith('Z') ? m : `${m}Z`)
                return Number.isFinite(t) && Math.abs(t - nowEst) <= 36 * 3600000 ? '<iso>' : m
            })
    }
    let normQuery = (sp) => [...sp.entries()].map(([k, v]) => [k, k === 'timestamp' ? (/^\d{13}$/.test(v) ? '<ts>' : v) : k === 'signature' ? '<sig>' : normText(v)])
    let normHeaders = (raw) => {
        let out = []
        for (let i = 0; i < raw.length; i += 2) {
            let k = raw[i]
            let v = raw[i + 1]
            if (k.toLowerCase() === 'user-agent') {
                v = v.replace(/^(@binance\/[\w-]+)\/(\d+\.\d+\.\d+)/, (m, name, ver) => {
                    uaVers.set(name, ver)
                    return `${name}/<sdkver>`
                })
            }
            out.push([k, normText(v)])
        }
        return out
    }
    let normRec = (r) => {
        let u = new URL(r.url, 'http://x')
        return {
            method: r.method,
            path: u.pathname,
            query: normQuery(u.searchParams),
            sigOk: r.sigOk,
            headers: normHeaders(r.rawHeaders),
            body: r.body ? normQuery(new URLSearchParams(r.body)) : '',
            status: r.status,
            resHeaders: r.resHeaders,
            resBody: normText(r.resBody),
        }
    }
    let normResult = (res) => (res ? { ok: res.ok, v: normText(res.ok ? res.value : res.error) } : null)
    return { normRec, normResult, uaVers }
}

//第一個差異之路徑與兩側摘要
let firstDiff = (a, b, path = '') => {
    if (JSON.stringify(a) === JSON.stringify(b)) {
        return null
    }
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
        for (let k of new Set([...Object.keys(a), ...Object.keys(b)])) {
            let d = firstDiff(a[k], b[k], `${path}.${k}`)
            if (d) {
                return d
            }
        }
    }
    return { path, a: JSON.stringify(a)?.slice(0, 200), b: JSON.stringify(b)?.slice(0, 200) }
}

let countSig = (d, v) => d.scenarios.reduce((n, s) => n + s.recs.filter((r) => r.sigOk === v).length, 0)

let compare = (A, B) => {
    let nA = mkNorm(nowOf(A))
    let nB = mkNorm(nowOf(B))
    let ga = new Map(A.scenarios.map((s) => [s.name, s]))
    let gb = new Map(B.scenarios.map((s) => [s.name, s]))
    let names = [...new Set([...ga.keys(), ...gb.keys()])]
    let diffs = []
    let nReqA = 0
    let nReqB = 0
    for (let name of names) {
        let sa = ga.get(name)
        let sb = gb.get(name)
        if (!sa || !sb) {
            diffs.push({ name, kind: sa ? '情境只在A' : '情境只在B' })
            continue
        }
        nReqA += sa.recs.length
        nReqB += sb.recs.length
        if (sa.recs.length !== sb.recs.length) {
            //請求數不同: 短側(正規化後)須為長側之子序列才算「僅請求數不同」(輪詢次數隨負載而變), 否則為內容差異; 多出者列 method+path
            let aShort = sa.recs.length < sb.recs.length
            let [sS, sL, nS, nL] = aShort ? [sa, sb, nA, nB] : [sb, sa, nB, nA]
            let kS = sS.recs.map((r) => JSON.stringify(nS.normRec(r)))
            let kL = sL.recs.map((r) => JSON.stringify(nL.normRec(r)))
            let j = 0
            let extras = []
            for (let i = 0; i < kL.length; i++) {
                if (j < kS.length && kL[i] === kS[j]) {
                    j++
                }
                else {
                    extras.push(`${sL.recs[i].method} ${new URL(sL.recs[i].url, 'http://x').pathname}`)
                }
            }
            diffs.push({ name, kind: `請求數不同 ${sa.recs.length} vs ${sb.recs.length}${j === kS.length ? `(僅請求數不同: ${aShort ? 'B' : 'A'} 多出 ${extras.join(', ')})` : '(短側非長側之子序列: 內容亦不同)'}`, countOnly: j === kS.length, extras: j === kS.length ? extras : [] })
            continue
        }
        let d = firstDiff(nA.normResult(sa.result), nB.normResult(sb.result), 'result')
        if (d) {
            diffs.push({ name, kind: '回傳或錯誤不同', ...d })
            continue
        }
        for (let i = 0; i < sa.recs.length; i++) {
            let d2 = firstDiff(nA.normRec(sa.recs[i]), nB.normRec(sb.recs[i]), `req[${i}]`)
            if (d2) {
                diffs.push({ name, kind: '請求或回應不同', ...d2 })
                break
            }
        }
    }
    return { diffs, nGroups: names.length, nReqA, nReqB, uaA: Object.fromEntries(nA.uaVers), uaB: Object.fromEntries(nB.uaVers), sigBadA: countSig(A, false), sigBadB: countSig(B, false), sigOkA: countSig(A, true), sigOkB: countSig(B, true) }
}

let report = (A, B, r) => {
    console.log(`A=${A.meta.label} ${JSON.stringify(A.meta.versions)}  B=${B.meta.label} ${JSON.stringify(B.meta.versions)}`)
    console.log(`情境(群組) ${r.nGroups}; 請求 A=${r.nReqA} B=${r.nReqB}; 簽章核對 A ok=${r.sigOkA} bad=${r.sigBadA}, B ok=${r.sigOkB} bad=${r.sigBadB}`)
    console.log(`UA 版號 A=${JSON.stringify(r.uaA)} B=${JSON.stringify(r.uaB)}(比對時已以占位取代)`)
    let nCount = r.diffs.filter((d) => d.countOnly).length
    console.log(`差異: ${r.diffs.length}${nCount > 0 ? `(內容不同 ${r.diffs.length - nCount}、僅請求數不同 ${nCount})` : ''}`)
    if (nCount > 0) {
        //僅請求數不同者之多出請求種類(整檔對拍時輪詢次數隨負載而變, 以同樹兩次互比之同表校準)
        let hist = new Map()
        for (let d of r.diffs.filter((x) => x.countOnly)) {
            for (let e of d.extras) {
                hist.set(e, (hist.get(e) || 0) + 1)
            }
        }
        console.log(`僅請求數不同之多出請求種類: ${[...hist.entries()].map(([k, v]) => `${k} ×${v}`).join('; ')}`)
    }
    for (let d of r.diffs.slice(0, showN)) {
        console.log(`  - ${d.name}: ${d.kind}${d.path ? ` @ ${d.path}\n      A: ${d.a}\n      B: ${d.b}` : ''}`)
    }
    if (r.diffs.length > showN) {
        console.log(`  ... 另 ${r.diffs.length - showN} 項`)
    }
}

if (flag('--summary')) {
    let d = load(files[0], false)
    console.log('label', d.meta.label, JSON.stringify(d.meta.versions), 'nestedCommon', JSON.stringify(d.meta.nested), 'blocked', d.meta.blocked.length)
    for (let s of d.scenarios) {
        let txt = s.result.ok ? s.result.value : s.result.error
        console.log(`${s.result.ok ? 'OK ' : 'ERR'} req=${String(s.recs.length).padStart(2)} ${s.name.padEnd(42)} ${String(txt).slice(0, 150)}`)
    }
    console.log('簽章核對 ok', countSig(d, true), 'bad', countSig(d, false))
}
else if (flag('--selfcheck')) {
    let base = load(files[0], false)
    let clone = () => JSON.parse(JSON.stringify(base))
    let cases = []
    let add = (name, mut, same = false, need = null) => cases.push({ name, mut, same, need })
    let biggest = (d) => d.scenarios.reduce((m, s) => (s.recs.length > m.recs.length ? s : m), d.scenarios[0])
    let allRecs = (d) => d.scenarios.flatMap((s) => s.recs)
    add('M0 不變(須判為相同)', () => { })
    add('M1 少一個請求', (d) => {
        biggest(d).recs.pop()
    })
    add('M2 少一個情境', (d) => {
        d.scenarios.splice(5, 1)
    })
    add('M3 多一個請求', (d) => {
        let s = biggest(d)
        s.recs.push(JSON.parse(JSON.stringify(s.recs[0])))
    })
    add('M4 改一個查詢數字(quantity 末位)', (d) => {
        let r = allRecs(d).find((x) => /quantity=0\.0\d/.test(x.url))
        r.url = r.url.replace(/(quantity=0\.0\d*)(\d)/, (m, a, b) => `${a}${(Number(b) + 1) % 10}`)
    })
    add('M5 改一個標頭值(X-MBX-APIKEY 末字)', (d) => {
        let r = allRecs(d)[3]
        let i = r.rawHeaders.findIndex((x) => x.toLowerCase() === 'x-mbx-apikey')
        r.rawHeaders[i + 1] += 'x'
    })
    add('M6 改回傳之一個數字(uTrade)', (d) => {
        let s = d.scenarios.find((x) => x.result.ok && /"uTrade":"22\.00"/.test(x.result.value))
        s.result.value = s.result.value.replace('"uTrade":"22.00"', '"uTrade":"21.00"')
    })
    add('M7 改回應本文之一個數字', (d) => {
        let r = allRecs(d).find((x) => /"markPrice":"3000\.00"/.test(x.resBody))
        r.resBody = r.resBody.replace('3000.00', '3000.01')
    })
    add('M8 同情境內互換兩個請求之次序', (d) => {
        let s = biggest(d)
        let t = s.recs[1]
        s.recs[1] = s.recs[2]
        s.recs[2] = t
    })
    add('M9 UA 套件名變動(不只版號)', (d) => {
        let r = allRecs(d)[0]
        let i = r.rawHeaders.findIndex((x) => x.toLowerCase() === 'user-agent')
        r.rawHeaders[i + 1] = r.rawHeaders[i + 1].replace('@binance/', '@binanc/')
    })
    add('M10 簽章核對失敗', (d) => {
        allRecs(d).find((x) => x.sigOk === true).sigOk = false
    })
    add('M11 少一個標頭', (d) => {
        allRecs(d)[2].rawHeaders.splice(0, 2)
    })
    add('M12 改狀態碼', (d) => {
        allRecs(d).find((x) => x.status === 200).status = 201
    })
    //隨機單號之遮蔽: A 側與 B 側各植入一個單號(mut 之第二參數為 A 側之副本), 遮蔽僅限 me-<ms>-<8 碼>
    let putId = (d, id) => {
        let r = allRecs(d)[0]
        r.url += `${r.url.includes('?') ? '&' : '?'}newClientOrderId=${id}`
    }
    let msNow = nowOf(base)
    add('M13 單號 me-<毫秒>-<8碼> 之隨機碼不同(須判為相同)', (d, a) => {
        putId(a, `me-${msNow}-AbCdEfGh`)
        putId(d, `me-${msNow}-ZyXwVuTs`)
    }, true)
    add('M14 單號之隨機碼長度變動(8碼改7碼)', (d, a) => {
        putId(a, `me-${msNow}-AbCdEfGh`)
        putId(d, `me-${msNow}-ZyXwVuT`)
    })
    add('M15 單號前綴變動(me- 改 xe-)', (d, a) => {
        putId(a, `me-${msNow}-AbCdEfGh`)
        putId(d, `xe-${msNow}-ZyXwVuTs`)
    })
    add('M16 毫秒緊接底線之編號(tdid-res-<毫秒>_ENTRY)其毫秒不同(須判為相同)', (d, a) => {
        putId(a, `tdid-res-${msNow}_ENTRY`)
        putId(d, `tdid-res-${msNow + 1234}_ENTRY`)
    }, true)
    add('M17 rt-<pid>-m0_ENTRY 之 pid 不同(須判為相同)', (d, a) => {
        putId(a, 'rt-10780-m0_ENTRY')
        putId(d, 'rt-6584-m0_ENTRY')
    }, true)
    add('M18 rt-<pid>-m0_ENTRY 與 rt-<pid>-m1_ENTRY(pid 之後之字樣不同)', (d, a) => {
        putId(a, 'rt-10780-m0_ENTRY')
        putId(d, 'rt-6584-m1_ENTRY')
    })
    add('M19 同一情境多一個請求且另一請求之查詢數字被改(須判為內容不同, 不得歸為僅請求數不同)', (d) => {
        let s = d.scenarios.find((x) => x.recs.some((r) => /quantity=0\.0\d/.test(r.url)))
        s.recs.push(JSON.parse(JSON.stringify(s.recs[0])))
        let r = s.recs.find((x) => /quantity=0\.0\d/.test(x.url))
        r.url = r.url.replace(/(quantity=0\.0\d*)(\d)/, (m, a, b) => `${a}${(Number(b) + 1) % 10}`)
    }, false, (r) => r.diffs.some((x) => !x.countOnly))
    add('M20 單純多一個請求(須判為不同, 且歸為僅請求數不同)', (d) => {
        let s = biggest(d)
        s.recs.push(JSON.parse(JSON.stringify(s.recs[0])))
    }, false, (r) => r.diffs.length > 0 && r.diffs.every((x) => x.countOnly))
    let bad = 0
    for (let c of cases) {
        let d = clone()
        let a = clone()
        c.mut(d, a)
        let r = compare(a, d)
        let different = r.diffs.length > 0
        let pass = different === !(c.name.startsWith('M0') || c.same) && (!c.need || c.need(r))
        if (!pass) {
            bad++
        }
        console.log(`${pass ? 'PASS' : 'FAIL'} ${c.name}: 判為${different ? '不同' : '相同'}${r.diffs[0] ? ` (${r.diffs[0].name}: ${r.diffs[0].kind}${r.diffs[0].path ? ` @ ${r.diffs[0].path}` : ''})` : ''}`)
    }
    console.log(`自檢: ${cases.length - bad}/${cases.length} 通過`)
    process.exit(bad ? 2 : 0)
}
else {
    let suite = flag('--suite')
    let A = load(files[0], suite)
    let B = load(files[1], suite)
    let r = compare(A, B)
    report(A, B, r)
    process.exit(r.diffs.length ? 1 : 0)
}
