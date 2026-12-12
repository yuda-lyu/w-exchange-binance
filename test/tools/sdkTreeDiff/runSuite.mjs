// SDK 升版對拍用(規則 R-SDK): 於某棵樹內跑全部 test/*.test.mjs(同 package.json 之 test 指令), 預載 recHook.mjs,
// 結束時把假伺服器收到之全部請求與回應寫成 JSONL, 供 cmpRuns.mjs --suite 比對新舊兩棵樹.
// 用法(cwd 為該樹之根): node test/tools/sdkTreeDiff/runSuite.mjs <輸出檔.jsonl> [mocha 其餘引數, 如指定測試檔]
//   子行程離開碼即 mocha 之離開碼. 不連外(各測試自帶網路守門).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'


let [out, ...rest] = process.argv.slice(2)
if (!out) {
    throw new Error('usage: runSuite.mjs <out.jsonl> [mocha args]')
}
let tree = process.cwd()
let mocha = path.join(tree, 'node_modules', 'mocha', 'bin', 'mocha.js')
if (!fs.existsSync(mocha)) {
    throw new Error(`cwd 不是一棵樹(找不到 ${path.relative(tree, mocha)})`)
}
let hook = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'recHook.mjs')).href
let files = rest.length > 0 ? rest : ['test/*.test.mjs']
let r = spawnSync(process.execPath, [mocha, '--no-parallel', ...files, '--timeout', '180000'], {
    cwd: tree,
    env: { ...process.env, NODE_OPTIONS: `--import=${hook}`, EB_REC_OUT: path.resolve(tree, out) },
    stdio: 'inherit',
    windowsHide: true,
})
process.exit(r.status === null ? 1 : r.status)
