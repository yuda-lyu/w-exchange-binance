import assert from 'assert'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'
import getRecentRange from './tools/getRecentRange.mjs'


//規格來源: w-trade-backtest/src/ott.mjs之匯出(本套件之範例腳本與連外測試所依賴; 本套件不自留複本, 見sgud/rule/rulebook.md之R-DATE)
//  nowTpeStr()回傳當下台北時間字串'YYYY-MM-DDTHH:mm:ssZ'、nowTpeStrp()回傳'YYYYMMDDHHmmss'; 台北時區固定, 不隨主機時區
//  主機時區以子行程之env.TZ指定, 並斷言getTimezoneOffset確已生效(Git Bash之TZ=區/城不傳給原生程式, 故不用)


let fpRunner = fileURLToPath(new URL('./tools/ottNowRunner.mjs', import.meta.url))


//zones, 主機時區與其於2025-01-01、2025-07-01之getTimezoneOffset(分鐘), 供確認env.TZ已生效
let zones = {
    'Asia/Taipei': [-480, -480],
    'UTC': [0, 0],
    'America/New_York': [300, 240],
    'America/Havana': [300, 240],
    'Europe/London': [0, -60],
    'Australia/Lord_Howe': [-660, -630],
    'Pacific/Apia': [-780, -780],
}


//cases, 固定之瞬時與其台北時間(手算; 現行偏移UTC+8, 末例為台北日光節約期間之UTC+9), recent為該瞬時之近3日區間起訖
//  前5例之台北牆鐘時刻落在某主機時區之日光節約空窗或整日被跳過之日: 倫敦(2025-03-30 01:00~02:00)、紐約(2025-03-09 02:00~03:00)、Lord Howe(2025-10-05 02:00~02:30)、哈瓦那(2025-03-09 00:00~01:00)、Apia(2011-12-30整日)
let cases = [
    { at: '2025-03-29T17:30:00Z', str: '2025-03-30T01:30:00+08:00', strp: '20250330013000', tStart: '2025-03-27T01:30:00' },
    { at: '2025-03-08T18:30:00Z', str: '2025-03-09T02:30:00+08:00', strp: '20250309023000', tStart: '2025-03-06T02:30:00' },
    { at: '2025-10-04T18:15:07Z', str: '2025-10-05T02:15:07+08:00', strp: '20251005021507', tStart: '2025-10-02T02:15:07' },
    { at: '2025-03-08T16:30:00Z', str: '2025-03-09T00:30:00+08:00', strp: '20250309003000', tStart: '2025-03-06T00:30:00' },
    { at: '2011-12-30T04:00:09Z', str: '2011-12-30T12:00:09+08:00', strp: '20111230120009', tStart: '2011-12-27T12:00:09' },
    { at: '2025-11-01T17:30:00Z', str: '2025-11-02T01:30:00+08:00', strp: '20251102013000', tStart: '2025-10-30T01:30:00' }, //紐約回撥之重複時段
    { at: '2025-12-31T16:00:00Z', str: '2026-01-01T00:00:00+08:00', strp: '20260101000000', tStart: '2025-12-29T00:00:00' }, //跨年
    { at: '2024-02-28T16:00:01Z', str: '2024-02-29T00:00:01+08:00', strp: '20240229000001', tStart: '2024-02-26T00:00:01' }, //閏日
    { at: '2026-06-30T15:59:59Z', str: '2026-06-30T23:59:59+08:00', strp: '20260630235959', tStart: '2026-06-27T23:59:59' },
    { at: '2025-12-31T15:59:59.999Z', str: '2025-12-31T23:59:59+08:00', strp: '20251231235959', tStart: '2025-12-28T23:59:59' }, //跨年前1毫秒: 秒以下捨去, 不進位至次年
    { at: '1974-04-15T00:00:00Z', str: '1974-04-15T09:00:00+09:00', strp: '19740415090000', tStart: '1974-04-12T09:00:00' }, //偏移取自時區資料而非寫死
]


let run = (tz) => {
    let p = spawnSync(process.execPath, [fpRunner, JSON.stringify(cases.map((c) => c.at))], { env: { ...process.env, TZ: tz }, encoding: 'utf8', windowsHide: true, timeout: 60000 })
    assert.strictEqual(p.status, 0, `子行程失敗(${tz}): ${p.stderr}`)
    return JSON.parse(p.stdout)
}


describe('ott之現在字串 (不連網)', function() {
    this.timeout(180000)

    for (let tz of Object.keys(zones)) {
        it(`主機時區${tz}: nowTpeStr、nowTpeStrp、近3日區間皆為台北時間`, function() {
            let r = run(tz)
            assert.deepStrictEqual(r.offsets, zones[tz], `env.TZ未生效: ${tz}`)
            assert.strictEqual(r.rows.length, cases.length)
            let got = r.rows.map((o) => ({ at: o.at, str: o.nowTpeStr, strp: o.nowTpeStrp, tStart: o.recent.tStart, tEnd: o.recent.tEnd }))
            let ref = cases.map((c) => ({ at: c.at, str: c.str, strp: c.strp, tStart: c.tStart, tEnd: c.str.slice(0, 19) }))
            assert.deepStrictEqual(got, ref)
        })
    }

})


describe('近N日查詢區間 getRecentRange (不連網)', function() {

    //規格: 起日為訖日之曆日前nDays日(閏年、跨月、跨年依格里曆), 時分秒同訖
    let rows = [
        { n: 3, tEnd: '2026-12-04T02:30:00', tStart: '2026-12-01T02:30:00' },
        { n: 3, tEnd: '2024-03-01T10:00:00', tStart: '2024-02-27T10:00:00' }, //閏年之2月29日算一日
        { n: 3, tEnd: '2023-03-01T10:00:00', tStart: '2023-02-26T10:00:00' }, //平年
        { n: 3, tEnd: '2026-01-02T00:00:00', tStart: '2025-12-30T00:00:00' }, //跨年
        { n: 0, tEnd: '2026-05-10T23:59:59', tStart: '2026-05-10T23:59:59' }, //起訖相同
        { n: 400, tEnd: '2026-02-28T12:34:56', tStart: '2025-01-24T12:34:56' },
        { n: 1, tEnd: '0099-03-01T12:00:00', tStart: '0099-02-28T12:00:00' }, //年份0~99不得對映為1900~1999
    ]

    for (let v of rows) {
        it(`${v.tEnd}往前${v.n}日為${v.tStart}`, function() {
            assert.deepStrictEqual(getRecentRange(v.n, v.tEnd), { tStart: v.tStart, tEnd: v.tEnd })
        })
    }

    it('輸入無效即拋錯, 不回殘缺之字串', function() {
        for (let tEnd of ['2025-02-30T10:00:00', '2025-03-01T99:99:99', '2025-03-01', '', null]) {
            assert.throws(() => getRecentRange(3, tEnd), /^Error: invalid tEnd: /, String(tEnd))
        }
        for (let n of [null, -1, 1.5, '', 'a']) {
            assert.throws(() => getRecentRange(n, '2025-03-01T10:00:00'), /^Error: invalid nDays: must be /, String(n))
        }
        assert.throws(() => getRecentRange(1, '0000-01-01T00:00:00'), /^Error: invalid nDays: start day /)
    })

})
