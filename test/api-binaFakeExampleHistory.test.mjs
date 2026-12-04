import assert from 'assert'
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath, pathToFileURL } from 'url'
import { blocked, mkFake, startFake, stopFake } from './tools/binaFakeServer.mjs'


//範例腳本g_contract_listOrdersHistory.mjs之依tdid配對實際損益(本機假伺服器)
//  成交(accountTradeList)之orderId: 普通單即該單之orderId; algo單(止盈止損)觸發後為其actualOrderId, 歷史訂單中algo單之orderId欄為algoId(另一號段)
//  故觸發後之出場成交須計入其tdid, 不得落入「無法對回tdid」, algoId亦不得當成orderId配對
//  以子行程實跑該腳本: cwd為test/_tmp下之暫存夾(內放只含假金鑰與本機端點之settings.json, 不讀本庫之設定), 子行程掛網路守門
describe('範例腳本: 依tdid配對實際損益 (本機假伺服器)', function() {
    this.timeout(180000)

    let fdRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    let fdTmp = path.join(fdRoot, 'test', '_tmp', 'exampleHistory')
    let fx = null
    let res = null

    let T = (s) => Date.parse(`2026-05-04T${s}+08:00`)
    let BIG_ID = '8389765700000000503' //超過Number.MAX_SAFE_INTEGER, 轉Number即失真

    let trade = (id, orderId, pnl, fee, time) => ({ id, orderId, time, side: 'SELL', positionSide: 'LONG', price: '3000', qty: '0.007', quoteQty: '21', commission: String(fee), commissionAsset: 'USDT', realizedPnl: String(pnl), maker: false, buyer: false })

    let run = () => new Promise((resolve, reject) => {
        let env = { ...process.env }
        delete env.BINA_LIVE_TEST
        let guard = pathToFileURL(path.join(fdRoot, 'test', 'tools', 'binaNetGuard.mjs')).href
        let p = spawn(process.execPath, ['--import', guard, path.join(fdRoot, 'g_contract_listOrdersHistory.mjs')], { cwd: fdTmp, env, windowsHide: true })
        let stdout = ''
        let stderr = ''
        let timer = setTimeout(() => p.kill(), 60000)
        p.stdout.setEncoding('utf8')
        p.stderr.setEncoding('utf8')
        p.stdout.on('data', (d) => {
            stdout += d
        })
        p.stderr.on('data', (d) => {
            stderr += d
        })
        p.on('error', reject)
        p.on('close', (code) => {
            clearTimeout(timer)
            resolve({ code, stdout, stderr })
        })
    })

    before(async () => {
        await startFake()
        fx = mkFake()

        //普通單: 兩筆策略進場、兩筆手動單, 及一張algo單觸發後由交易所下出之單(clientOrderId非tdid-格式)
        fx.ex.addOrder({ orderId: 101, clientOrderId: 'tdid-a_ENTRY', time: T('10:00:00'), updateTime: T('10:00:01') })
        fx.ex.addOrder({ orderId: 102, clientOrderId: 'tdid-b_ENTRY', time: T('11:00:00'), updateTime: T('11:00:02') })
        fx.ex.addOrder({ orderId: 103, clientOrderId: 'web_manual1', time: T('12:00:00'), updateTime: T('12:00:03') })
        fx.ex.addOrder({ orderId: 105, clientOrderId: 'web_manual2', time: T('12:30:00'), updateTime: T('12:30:03') })
        fx.ex.addOrder({ orderId: 504, clientOrderId: 'autoclose-504', side: 'SELL', time: T('14:00:00'), updateTime: T('14:00:05') })

        //algo單: a之止盈觸發(BIG_ID)、止損未觸發; b之止損觸發(504)、止盈未觸發
        //  b之兩張algo單之algoId刻意與兩筆手動單之orderId同號(已觸發103、未觸發105): algoId不得當orderId配對
        fx.ex.addAlgo({ algoId: 201, clientAlgoId: 'tdid-a_TP', orderType: 'TAKE_PROFIT_MARKET', algoStatus: 'FINISHED', actualOrderId: BIG_ID, createTime: T('10:00:06') })
        fx.ex.addAlgo({ algoId: 202, clientAlgoId: 'tdid-a_SL', algoStatus: 'EXPIRED', actualOrderId: '', createTime: T('10:00:07') })
        fx.ex.addAlgo({ algoId: 103, clientAlgoId: 'tdid-b_SL', algoStatus: 'FINISHED', actualOrderId: '504', createTime: T('11:00:08') })
        fx.ex.addAlgo({ algoId: 105, clientAlgoId: 'tdid-b_TP', orderType: 'TAKE_PROFIT_MARKET', algoStatus: 'CANCELED', actualOrderId: '', createTime: T('11:00:09') })

        let trades = [
            trade(1, 101, 0, 0.01, T('10:00:01')),
            trade(2, 'BIG', 9.5, 0.02, T('13:00:04')),
            trade(3, 102, 0, 0.03, T('11:00:02')),
            trade(4, 504, -4.25, 0.04, T('14:00:05')),
            trade(5, 103, 2, 0.05, T('12:00:03')),
            trade(6, 105, 1.5, 0.06, T('12:30:03')),
        ]
        //a之出場成交之orderId超過安全整數, 以整數字面回覆(幣安合約之orderId可達19位)
        fx.on('GET /fapi/v1/userTrades', [{ reply: { status: 200, body: JSON.stringify(trades).replace('"orderId":"BIG"', `"orderId":${BIG_ID}`) } }])

        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        fs.writeFileSync(path.join(fdTmp, 'settings.json'), JSON.stringify(fx.st))
        res = await run()
    })
    after(async () => {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdUp = path.dirname(fdTmp)
        if (fs.existsSync(fdUp) && fs.readdirSync(fdUp).length === 0) {
            fs.rmdirSync(fdUp)
        }
        await stopFake()
        assert.deepStrictEqual(blocked, [], '不得有連外嘗試')
    })

    it('前提: 腳本跑完且查詢確實打到假伺服器', function() {
        assert.strictEqual(res.code, 0, res.stderr)
        assert.ok(fx.count('GET /fapi/v1/userTrades') >= 1 && fx.count('GET /fapi/v1/allAlgoOrders') >= 1, res.stdout)
        assert.ok(res.stdout.includes('[C] 依tdid實際損益'), res.stdout)
    })

    it('algo單觸發後之成交計入其tdid; 手動單之成交列於無法對回tdid', function() {
        //[名稱, 成交筆數, realizedPnl, 手續費, 淨損益]
        let rows = [...res.stdout.matchAll(/^\s+(\S+) \| 成交(\d+)筆 \| realizedPnl=(\S+) \| fee=(\S+) \| 淨損益=(\S+?)\r?$/gm)]
            .map((m) => [m[1], Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])])
        assert.deepStrictEqual(rows, [
            ['tdid-a', 2, 9.5, 0.03, 9.47],
            ['tdid-b', 2, -4.25, 0.07, -4.32],
            ['(無法對回tdid)', 2, 3.5, 0.11, 3.39],
        ])
    })

    it('總淨損益為各列淨損益之和', function() {
        let m = res.stdout.match(/總淨損益 = (\S+) USDT/)
        assert.strictEqual(Number(m && m[1]), 8.54)
    })

})
