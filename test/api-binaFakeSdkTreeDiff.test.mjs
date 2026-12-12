import assert from 'assert'
import fs from 'fs'
import { spawnSync } from 'child_process'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'


//SDK 升版對拍工具之自檢(規則 R-SDK 升版比對作法; 工具在 test/tools/sdkTreeDiff/): 升版時以此工具比對新舊兩棵相依樹,
//故工具本身須於全套內持續可用: 情境執行器於目前之樹下跑得完且簽章皆驗過; 比對器把「多一個請求、少一個情境、改一個數字」等植入之變異判為不同
describe('SDK 升版對拍工具 (本機假伺服器, 子行程)', function() {
    this.timeout(180000)

    let root = join(dirname(fileURLToPath(import.meta.url)), '..')
    let dirTmp = join(root, 'test', '_tmp', 'sdkTreeDiff')
    let fileRun = join(dirTmp, 'run.json')
    let runNode = (args) => spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 150000 })

    before(() => {
        fs.rmSync(dirTmp, { recursive: true, force: true })
        fs.mkdirSync(dirTmp, { recursive: true })
    })
    after(() => {
        fs.rmSync(dirTmp, { recursive: true, force: true })
    })

    it('情境執行器: 目前之樹下跑完全部情境, 涵蓋全部下單與取消端點, 每個簽署請求之簽章皆驗過, 無連外嘗試', () => {
        let r = runNode(['test/tools/sdkTreeDiff/runScenarios.mjs', 'self', fileRun])
        assert.strictEqual(r.status, 0, `離開碼 ${r.status}: ${r.stderr}`)
        let j = JSON.parse(fs.readFileSync(fileRun, 'utf8'))
        assert.deepStrictEqual(j.blocked, [], '不得有連外嘗試')
        assert.ok(j.scenarios.length >= 50, `情境數 ${j.scenarios.length}`)
        let recs = j.scenarios.flatMap((s) => s.recs)
        assert.ok(recs.length >= 150, `請求數 ${recs.length}`)
        assert.strictEqual(recs.filter((x) => x.sigOk === false).length, 0, '簽章不符之請求數')
        assert.ok(recs.filter((x) => x.sigOk === true).length >= 100, '簽署請求數')
        let keys = new Set(recs.map((x) => `${x.method} ${new URL(x.url, 'http://x').pathname}`))
        for (let k of [
            'POST /api/v3/order', 'POST /api/v3/orderList/oco', 'POST /api/v3/orderList/otoco',
            'POST /fapi/v1/order', 'POST /fapi/v1/algoOrder', 'DELETE /fapi/v1/order', 'DELETE /fapi/v1/algoOrder',
            'DELETE /fapi/v1/allOpenOrders', 'DELETE /fapi/v1/algoOpenOrders', 'GET /fapi/v1/allOrders', 'GET /fapi/v1/userTrades',
        ]) {
            assert.ok(keys.has(k), `情境未走到端點 ${k}`)
        }
        //成功與拋錯之情境皆有(只有一種則比對無法驗錯誤語意)
        assert.ok(j.scenarios.some((s) => s.result.ok) && j.scenarios.some((s) => !s.result.ok), '成功與拋錯之情境皆須有')
    })

    it('比對器自檢: 不變判為相同; 少一個請求、少一個情境、多一個請求、改查詢數字、改標頭、改回傳數字、改回應數字、換次序、改簽章核對、改狀態碼皆判為不同; 自產單號之隨機碼、毫秒、pid 之不同判為相同, 碼長、前綴或其後字樣變動判為不同; 多一個請求歸為僅請求數不同, 多一個請求且另一請求之內容被改則歸為內容不同', () => {
        assert.ok(fs.existsSync(fileRun), '前一案須已產出情境輸出')
        let r = runNode(['test/tools/sdkTreeDiff/cmpRuns.mjs', '--selfcheck', fileRun])
        assert.strictEqual(r.status, 0, `自檢離開碼 ${r.status}\n${r.stdout}\n${r.stderr}`)
        assert.match(r.stdout, /自檢: 21\/21 通過/)
        assert.ok(!/FAIL/.test(r.stdout), r.stdout)
    })

    it('比對器: 同一份輸出自比為 0 差; 兩份僅執行時刻不同之輸出(時間戳、簽章、毫秒時間)亦為 0 差', () => {
        assert.ok(fs.existsSync(fileRun), '前一案須已產出情境輸出')
        let a = JSON.parse(fs.readFileSync(fileRun, 'utf8'))
        let b = JSON.parse(JSON.stringify(a))
        //模擬另一次執行: 所有簽署請求之 timestamp 與 signature 改為另一組值(簽章值本身不入比對, sigOk 照舊)
        for (let rec of b.scenarios.flatMap((s) => s.recs)) {
            let u = new URL(rec.url, 'http://x')
            if (u.searchParams.has('timestamp')) {
                u.searchParams.set('timestamp', String(Number(u.searchParams.get('timestamp')) + 7))
                u.searchParams.set('signature', 'f'.repeat(64))
                rec.url = u.pathname + u.search
            }
        }
        let fileB = join(dirTmp, 'run-b.json')
        fs.writeFileSync(fileB, JSON.stringify(b))
        let r1 = runNode(['test/tools/sdkTreeDiff/cmpRuns.mjs', fileRun, fileRun])
        assert.strictEqual(r1.status, 0, r1.stdout)
        assert.match(r1.stdout, /差異: 0/)
        let r2 = runNode(['test/tools/sdkTreeDiff/cmpRuns.mjs', fileRun, fileB])
        assert.strictEqual(r2.status, 0, r2.stdout)
        assert.match(r2.stdout, /差異: 0/)
    })
})
