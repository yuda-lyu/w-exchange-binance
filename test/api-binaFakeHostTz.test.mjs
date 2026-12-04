import assert from 'assert'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'


//歷史查詢之起訖與回傳之時間字串不隨主機時區(規則見sgud/rule/rulebook.md之R-DATE; ott取w-trade-backtest/src/ott.mjs; 本機假伺服器)
//  主機時區以子行程之env.TZ指定, 並斷言getTimezoneOffset確已生效
//  起訖與時間欄皆為台北牆鐘; 期望值以固定時差之Date.parse求得(現行台北+08:00, 0099年為地方平時+08:06), 與被測碼無關
//  各主機取其日光節約空窗內之台北時刻: 該時刻落在主機空窗時, dayjs以本機時間承載台北時刻之寫法會偏移1小時(Lord Howe為30分)
//  子行程自起本機假伺服器(固定埠), 本檔不起
describe('歷史查詢起訖與回傳時間字串不隨主機時區 (子行程env.TZ, 本機假伺服器)', function() {
    this.timeout(180000)

    let fdTools = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tools')
    let ms = (s, off = '+08:00') => Date.parse(`${s}${off}`)
    let iso = (s) => `${s}+08:00`

    //主機時區、其getTimezoneOffset([1月, 7月])、其日光節約空窗內之台北時刻(台北與UTC主機無空窗, 取倫敦者作行為保持)
    let zones = [
        ['Asia/Taipei', [-480, -480], '2025-03-30T01:30:00'],
        ['UTC', [0, 0], '2025-03-30T01:30:00'],
        ['Europe/London', [0, -60], '2025-03-30T01:30:00'],
        ['America/New_York', [300, 240], '2025-03-09T02:00:00'],
        ['Australia/Lord_Howe', [-660, -630], '2025-10-05T02:00:00'],
        ['Atlantic/Azores', [60, 0], '2025-03-30T00:00:00'],
    ]

    //查詢起訖: [代號, 種類, 起, 訖, 期望起毫秒, 期望訖毫秒]
    let spans = [
        //字串: 倫敦主機之春季、Azores主機之秋季, 舊寫法之valueOf偏1小時
        ['strLondon', 'str', '2025-03-30T01:00:00', '2025-03-30T08:30:00'],
        ['strAzores', 'str', '2025-10-26T01:00:00', '2025-10-26T08:30:00'],
        ['strLeap', 'str', '2024-02-29T00:00:00', '2024-02-29T23:59:59'],
        //毫秒與Date: 各主機空窗內之瞬時, 舊寫法之valueOf偏移; 帶非0毫秒, 起訖須原值送出(不得截至秒)
        ['msLondon', 'ms', '2025-03-30T01:30:00.123', '2025-03-30T05:00:00.987'],
        ['msNewYork', 'ms', '2025-03-09T02:00:00.001', '2025-03-09T05:00:00.999'],
        ['msLordHowe', 'ms', '2025-10-05T02:00:00.500', '2025-10-05T05:00:00.250'],
        ['msAzores', 'ms', '2025-03-30T00:30:00.700', '2025-03-30T05:00:00.300'],
        ['dateLondon', 'date', '2025-03-30T01:30:00.456', '2025-03-30T05:00:00.654'],
        ['dateNewYork', 'date', '2025-03-09T02:00:00.321', '2025-03-09T05:00:00.789'],
    ]
    let ranges = spans.map(([id, kind, start, end]) => ({ id, kind, start: kind === 'str' ? start : iso(start), end: kind === 'str' ? end : iso(end) }))
    let expRange = Object.fromEntries(spans.map(([id, , start, end]) => [id, [ms(start), ms(end)]]))
    //年份0000~0099不得解讀成1900~1999(istime判有效之值即查詢所用之值)
    ranges.push({ id: 'strYear99', kind: 'str', start: '0099-12-31T00:00:00', end: '0099-12-31T01:00:00' })
    expRange.strYear99 = [ms('0099-12-31T00:00:00', '+08:06'), ms('0099-12-31T01:00:00', '+08:06')]

    //拒絕: 不存在之日期、未給timeEnd, 皆於任何請求前
    let MSG = (name) => `invalid ${name}: must be a time string YYYY-MM-DDTHH:mm:ss, a Date or a timestamp`
    let rejects = [
        { id: 'feb30Start', start: '2025-02-30T00:00:00', end: '2025-03-05T00:00:00', msg: MSG('timeStart') },
        { id: 'feb30End', start: '2025-02-01T00:00:00', end: '2025-02-30T00:00:00', msg: MSG('timeEnd') },
        { id: 'noEnd', start: '2025-03-01T00:00:00', msg: MSG('timeEnd') },
    ]

    //回傳之時間字串之瞬時(台北牆鐘): 各主機之空窗
    let times = ['2025-03-30T00:00:00', '2025-03-30T01:30:00', '2025-03-09T02:00:00', '2025-10-05T02:00:00']
    let expTimes = times.map((s) => [ms(s), s]).sort((a, b) => a[0] - b[0])

    let run = (tz, opTime) => {
        let env = { ...process.env, TZ: tz }
        delete env.BINA_LIVE_TEST
        let cfg = { ranges, rejects: rejects.map(({ id, start, end }) => ({ id, start, end })), times: times.map(iso), opTime: iso(opTime) }
        let r = spawnSync(process.execPath, [path.join(fdTools, 'hostTzRun.mjs'), JSON.stringify(cfg)], { env, encoding: 'utf8', windowsHide: true, timeout: 120000 })
        assert.strictEqual(r.status, 0, `子行程失敗(${tz}): ${r.stderr}`)
        return JSON.parse(String(r.stdout).trim().split('\n').pop())
    }

    for (let [tz, offsets, opTime] of zones) {

        describe(`主機時區${tz}`, function() {
            let r = null
            before(function() {
                r = run(tz, opTime)
            })

            it('前提: env.TZ已生效, 且無連外嘗試', function() {
                assert.deepStrictEqual(r.offsets, offsets, `env.TZ未生效: ${tz}`)
                assert.strictEqual(r.blocked, 0)
            })

            //got、exp: 各代號之[代號, 操作, 拋錯訊息(成功為null), 各請求端點之[startTime, endTime]]
            let sentOf = (ids) => r.ranges.filter((o) => ids.includes(o.id)).map((o) => [o.id, o.op, o.err, o.sent])
            let expOf = (ids) => ids.flatMap((id) => [
                [id, 'history', null, [[expRange[id]], [expRange[id]]]],
                [id, 'trades', null, [[expRange[id]]]],
            ])

            it('History、Trades送出之起訖為台北牆鐘之毫秒(字串、毫秒、Date)', function() {
                let ids = spans.map((x) => x[0])
                assert.deepStrictEqual(sentOf(ids), expOf(ids))
            })

            it('年份0000~0099之字串起訖照原年份查詢', function() {
                assert.deepStrictEqual(sentOf(['strYear99']), expOf(['strYear99']))
            })

            it('不存在之日期與未給timeEnd: 固定訊息, 請求0次', function() {
                let got = r.rejects.map((o) => [o.id, o.op, o.msg, o.nReq])
                let exp = rejects.flatMap((x) => [[x.id, 'history', x.msg, 0], [x.id, 'trades', x.msg, 0]])
                assert.deepStrictEqual(got, exp)
            })

            it('History、Trades之timeStr為台北牆鐘', function() {
                assert.deepStrictEqual(r.history.map((o) => o.slice(0, 2)), expTimes.flatMap((x) => [x, x]))
                assert.deepStrictEqual(r.history.map((o) => o[2]), expTimes.flatMap(() => [false, true]))
                assert.deepStrictEqual(r.trades, expTimes)
            })

            it('合約與現貨下單回傳之時間欄為台北牆鐘', function() {
                assert.deepStrictEqual([r.market, r.spotMarket, r.spotLimit], [opTime, opTime, [opTime, opTime]])
            })

        })

    }

})
