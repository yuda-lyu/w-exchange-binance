// SDK 升版對拍用(規則 R-SDK): 把本套件目前之相依樹複製成一棵獨立之「樹」(真實複製, 不建目錄連結),
// 供 runScenarios.mjs / runSuite.mjs 於其內執行. 升版前先複製一份作為舊樹, 升版後再複製一份作為新樹.
// 用法(於本套件根): node test/tools/sdkTreeDiff/mkTree.mjs <目的夾>
//   目的夾須位於本套件根之 ./tmp/ 之下且不存在或為空; 複製 node_modules、src、test/tools、test/*.test.mjs、
//   package.json、README.md、sgud/、toolg/、g_*.mjs 與 settings.example.json(README.md、sgud/、toolg/ 與後二者
//   供測試讀取; 少了它們全套於複本內會有測試因讀不到檔而失敗, 與 SDK 無關).
import fs from 'node:fs'
import path from 'node:path'


let dest = process.argv[2]
if (!dest) {
    throw new Error('usage: mkTree.mjs <dest under ./tmp/>')
}
let root = process.cwd()
let tmpRoot = path.resolve(root, 'tmp')
let to = path.resolve(root, dest)
if (!to.startsWith(tmpRoot + path.sep)) {
    throw new Error(`目的夾須位於 ./tmp/ 之下: ${to}`)
}
if (fs.existsSync(to) && fs.readdirSync(to).length > 0) {
    throw new Error(`目的夾須不存在或為空: ${to}`)
}
if (!fs.existsSync(path.join(root, 'node_modules'))) {
    throw new Error('cwd 不是本套件根(找不到 node_modules)')
}

fs.mkdirSync(to, { recursive: true })
let cp = (rel, filter) => fs.cpSync(path.join(root, rel), path.join(to, rel), { recursive: true, filter })
cp('node_modules')
cp('src')
cp(path.join('test', 'tools'))
cp('package.json')
cp('README.md')
for (let dir of ['sgud', 'toolg']) {
    if (fs.existsSync(path.join(root, dir))) {
        cp(dir)
    }
}
for (let fn of fs.readdirSync(root)) {
    if (/^g_.*\.mjs$/.test(fn) || fn === 'settings.example.json') {
        cp(fn)
    }
}
for (let fn of fs.readdirSync(path.join(root, 'test'))) {
    if (fn.endsWith('.test.mjs')) {
        cp(path.join('test', fn))
    }
}

//回報樹內之 @binance 套件版本與是否有巢狀副本
let ver = (p) => JSON.parse(fs.readFileSync(path.join(to, 'node_modules', '@binance', p, 'package.json'), 'utf8')).version
let nested = ['spot', 'derivatives-trading-usds-futures'].map((p) => fs.existsSync(path.join(to, 'node_modules', '@binance', p, 'node_modules', '@binance', 'common')))
console.log(`[mkTree] ${path.relative(root, to)}: common=${ver('common')} spot=${ver('spot')} derivatives=${ver('derivatives-trading-usds-futures')} nestedCommon=${JSON.stringify(nested)}`)
