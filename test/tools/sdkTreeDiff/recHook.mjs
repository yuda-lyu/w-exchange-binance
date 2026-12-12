// SDK 升版對拍用(規則 R-SDK): 記錄本程序內假伺服器收到之每個請求(方法、路徑、原始標頭序列、本文)與其回應(狀態、標頭、本文),
// 並以假金鑰之密鑰重算簽章(sigOk). 只掛一個 emit 包裝, 不改變請求處理之任何行為.
// 載入方式: 由 runScenarios.mjs 匯入, 或預載 NODE_OPTIONS=--import=<本檔 file URL>(runSuite.mjs 即如此);
// 環境變數 EB_REC_OUT 有值時, 於本程序結束時寫出全部紀錄(JSONL); 該變數於讀取後即自環境移除, 不傳給子行程.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'


let SECRETS = { PROD: 'fake-secret-prod', TEST: 'fake-secret-test', SPOTPROD: 'fake-secret-spot-prod', SPOTTEST: 'fake-secret-spot-test' }

let recs = globalThis.__ebRec || []
globalThis.__ebRec = recs

let enc = (sp) => [...sp.entries()].filter(([k]) => k !== 'signature').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')

//重算簽章: SDK 簽 buildQueryString(query, 不含 signature) + buildQueryString(body)
let verifySig = (rec) => {
    let u = new URL(rec.url, 'http://x')
    if (!u.searchParams.has('signature')) {
        return null
    }
    let kind = String(rec.headers['x-mbx-apikey'] || '').split(':')[0]
    let secret = SECRETS[kind]
    if (!secret) {
        return false
    }
    let msg = enc(u.searchParams) + (rec.body ? enc(new URLSearchParams(rec.body)) : '')
    return crypto.createHmac('sha256', secret).update(msg).digest('hex') === u.searchParams.get('signature')
}

if (!http.Server.prototype.emit.__ebHooked) {
    let origEmit = http.Server.prototype.emit
    let hooked = function(ev, req, res) {
        if (ev === 'request' && req && res) {
            let rec = {
                n: recs.length,
                method: req.method,
                url: req.url,
                rawHeaders: [...req.rawHeaders],
                headers: { ...req.headers },
                body: '',
                status: null,
                resHeaders: null,
                resBody: '',
                sigOk: null,
            }
            recs.push(rec)
            req.on('data', (c) => {
                rec.body += c
            })
            req.on('end', () => {
                rec.sigOk = verifySig(rec)
            })
            let wh = res.writeHead
            res.writeHead = function(status, headers) {
                rec.status = status
                rec.resHeaders = headers && typeof headers === 'object' && !Array.isArray(headers) ? { ...headers } : null
                return wh.apply(this, arguments)
            }
            let end = res.end
            res.end = function(chunk) {
                if (chunk != null && typeof chunk !== 'function') {
                    rec.resBody += chunk
                }
                return end.apply(this, arguments)
            }
        }
        return origEmit.apply(this, arguments)
    }
    hooked.__ebHooked = true
    http.Server.prototype.emit = hooked
}

let outFile = process.env.EB_REC_OUT
if (outFile) {
    delete process.env.EB_REC_OUT
    if (!globalThis.__ebExitHooked) {
        globalThis.__ebExitHooked = true
        process.on('exit', () => {
            fs.writeFileSync(outFile, recs.map((r) => JSON.stringify(r)).join('\n'))
        })
    }
}


export default recs
