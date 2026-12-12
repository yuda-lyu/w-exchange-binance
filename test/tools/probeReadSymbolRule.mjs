//以子行程呼叫readSymbolRule並印出正規化結果(JSON): 供test/unit-orderSymbolRule.test.mjs之「不陷入無窮迴圈」守門
//用法: node test/tools/probeReadSymbolRule.mjs '<symbolRule之JSON>'
//同步之無窮迴圈無法由mocha之逾時中斷, 於子行程呼叫並由父行程設逾時, 使其以失敗(而非整個測試行程懸置)呈現
import { decStr, readSymbolRule } from '../../src/checkOrderParams.mjs'

let o = JSON.parse(process.argv[2])
let r = readSymbolRule(o)
let s = (x) => decStr(x.m, x.s)
console.log(JSON.stringify({ tick: s(r.tick), step: s(r.step), minNotional: r.minNotional === null ? null : s(r.minNotional) }))
