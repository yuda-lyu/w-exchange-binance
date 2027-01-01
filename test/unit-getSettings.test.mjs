import fs from 'fs'
import path from 'path'
import util from 'util'
import assert from 'assert/strict'
import { fileURLToPath, pathToFileURL } from 'url'
import getSettings from '../src/getSettings.mjs'


//讀取工作目錄之設定檔 ./settings.json(JSON5; 存放交易所金鑰)之規則(R-SETTINGS, 見sgud/rule/rulebook_input.md):
//  合法之JSON5即回傳其值(檔首可帶BOM); 不存在、讀不到、不是合法JSON5各以固定訊息拋出, 三者以code分辨
//  錯誤物件之任何部分(message、stack、cause、各屬性、util.inspect)皆不含設定檔之路徑與內容; stack內之程式碼位置不在此限
//一律於test/_tmp下之暫存夾以假設定檔、假金鑰執行, 不讀套件根之設定檔
describe('讀取設定檔 getSettings (不連網)', function() {

    let fdRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    let fdTmp = path.join(fdRoot, 'test', '_tmp', 'getSettings')
    let KEY = 'FAKEKEY9f3ab27c'
    let SECRET = 'FAKESECRET51d0e8'

    let clean = () => {
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }

    before(() => {
        clean()
    })

    after(() => {
        clean()
    })

    //mkCase, 建立一個工作目錄, content為設定檔之內容(字串), null為不建立, 'folder'旗標為建立同名資料夾
    let mkCase = (name, content, opt = {}) => {
        let fd = path.join(fdTmp, name)
        let fp = path.join(fd, 'settings.json')
        fs.mkdirSync(opt.folder ? fp : fd, { recursive: true })
        if (content !== null) {
            fs.writeFileSync(fp, content, 'utf8')
        }
        return { fd, fp }
    }

    //readIn, 以fd為工作目錄呼叫f, 呼叫後必還原; 先確認工作目錄確為暫存夾才呼叫, 以免讀到套件根之設定檔
    let readIn = (fd, f = getSettings) => {
        let cwd = process.cwd()
        process.chdir(fd)
        try {
            assert.ok(path.relative(fd, process.cwd()) === '', '工作目錄須為暫存夾')
            return f()
        }
        finally {
            process.chdir(cwd)
        }
    }

    let catchIn = (fd, f) => {
        try {
            readIn(fd, f)
        }
        catch (err) {
            return err
        }
        assert.fail('須拋錯')
    }

    //pathForms, 一個路徑於訊息、JSON、網址中之各種寫法
    let pathForms = (p) => {
        let u = pathToFileURL(p).href
        return [p, p.replace(/\\/g, '/'), JSON.stringify(p).slice(1, -1), JSON.stringify(JSON.stringify(p)).slice(3, -3), u, decodeURI(u)]
    }

    //leaks, 錯誤物件之各種輸出中出現之禁用字樣(設定檔所在資料夾之路徑、金鑰、內容之專用字元)
    let leaks = (err, bans) => {
        let outs = {
            message: err.message,
            string: String(err),
            stack: err.stack,
            cause: util.inspect(err.cause, { showHidden: true, depth: null }),
            json: JSON.stringify(err),
            inspect: util.inspect(err),
            inspectAll: util.inspect(err, { showHidden: true, depth: null }),
            own: Reflect.ownKeys(err).map((k) => `${String(k)}=${String(err[k])}`).join('\n'),
        }
        let r = []
        for (let [k, s] of Object.entries(outs)) {
            for (let b of bans) {
                if (String(s).includes(b)) {
                    r.push(`${k}: ${b}`)
                }
            }
        }
        return r
    }

    //checkErr, 固定訊息、code、可列舉之鍵、不附原錯誤、無外洩
    let checkErr = (err, fd, msg, props, bans = []) => {
        assert.ok(err instanceof Error)
        assert.equal(err.message, msg)
        assert.deepEqual({ ...err }, props)
        assert.equal(Reflect.has(err, 'cause'), false) //原錯誤不附於任何屬性(util.inspect會展開不可列舉之cause)
        assert.deepEqual(leaks(err, [...pathForms(fd), KEY, SECRET, ...bans]), [])
    }

    let MSG_MISSING = 'settings.json not found'
    let MSG_READ = 'failed to read settings.json'
    let MSG_PARSE = 'invalid settings.json: must be valid JSON5'

    it('對照: 本檔之外洩判定對Node與JSON5之原錯誤、帶cause之錯誤皆判得出', () => {
        let { fd, fp } = mkCase('control', null)
        let errFs = null
        try {
            fs.readFileSync(fp, 'utf8')
        }
        catch (err) {
            errFs = err
        }
        let hit = leaks(errFs, pathForms(fd)).map((s) => s.split(':')[0])
        for (let k of ['message', 'string', 'stack', 'json', 'inspect', 'inspectAll', 'own']) {
            assert.ok(hit.includes(k), k)
        }
        let hitCause = leaks(new Error('fixed', { cause: errFs }), pathForms(fd)).map((s) => s.split(':')[0])
        assert.ok(hitCause.includes('cause') && hitCause.includes('inspect'))
        assert.ok(leaks(new Error(`invalid character '§' at 1:1`), ['§']).length > 0)
    })

    it('合法之JSON5: 依其值回傳(註解、尾逗號、單引號、未加引號之鍵、正號與十六進位數字); 每次呼叫重新讀檔', () => {
        let { fd, fp } = mkCase('valid', `{\n  //註解\n  symbol: 'ETHUSDT', uTrade: +22, hex: 0x10, list: [1, 2,],\n  "binance": { forTest: true, apiContractTest: { key: '${KEY}', secret: '${SECRET}', }, },\n}\n`)
        assert.deepEqual(readIn(fd), {
            symbol: 'ETHUSDT',
            uTrade: 22,
            hex: 16,
            list: [1, 2],
            binance: { forTest: true, apiContractTest: { key: KEY, secret: SECRET } },
        })
        fs.writeFileSync(fp, `{ symbol: '幣' }`, 'utf8')
        assert.deepEqual(readIn(fd), { symbol: '幣' })
    })

    it('檔首帶BOM: 同不帶BOM者', () => {
        let c = `{ symbol: 'ETHUSDT', binance: { apiContractTest: { key: '${KEY}' } } }`
        let { fd, fp } = mkCase('bom', `\uFEFF${c}`)
        assert.deepEqual([...fs.readFileSync(fp).subarray(0, 3)], [0xEF, 0xBB, 0xBF]) //前提: 檔首確為BOM
        assert.deepEqual(readIn(fd), { symbol: 'ETHUSDT', binance: { apiContractTest: { key: KEY } } })
    })

    it('檔不存在: 固定訊息, code為ENOENT, 不含路徑', () => {
        let { fd } = mkCase('missing', null)
        checkErr(catchIn(fd), fd, MSG_MISSING, { code: 'ENOENT' })
    })

    it('檔為資料夾: 讀不到之固定訊息, code為EISDIR, 不含路徑', () => {
        let { fd } = mkCase('folder', null, { folder: true })
        checkErr(catchIn(fd), fd, MSG_READ, { code: 'EISDIR' })
    })

    it('檔被占用或無權限(以替身拋出帶路徑之系統錯誤): 讀不到之固定訊息, code為系統錯誤碼, 不含路徑', () => {
        let { fd, fp } = mkCase('locked', `{ key: '${KEY}' }`)
        for (let code of ['EBUSY', 'EPERM', 'EACCES']) {
            let org = fs.readFileSync
            let n = 0
            let err = null
            fs.readFileSync = () => {
                n++
                throw Object.assign(new Error(`${code}: fake, open '${fp}'`), { errno: -1, code, syscall: 'open', path: fp })
            }
            try {
                err = catchIn(fd)
            }
            finally {
                fs.readFileSync = org
            }
            assert.equal(n, 1)
            checkErr(err, fd, MSG_READ, { code })
        }
    })

    it('內容不是合法JSON5: 固定訊息, code為E_INVALID_JSON5, 另附行列號, 不含內容之字元與金鑰', () => {
        let rows = [
            //[名稱, 內容, 行, 列, 內容之專用字元]
            ['first-line', `{ key: '${KEY}' § }`, 1, 26, ['§']],
            ['first-char', `龘{ key: '${KEY}' }`, 1, 1, ['龘']],
            ['later-line', `{\n  key: '${KEY}',\n  secret: '${SECRET}' ※\n}`, 3, 30, ['※']],
            ['bom-later-line', `\uFEFF{\n  key: '${KEY}',\n  secret: ${SECRET}\n}`, 3, 11, []],
            ['unclosed-string', `{\n  key: '${KEY}\n}`, 3, 0, []], //JSON5讀入換行後才報錯, 故為次行第0欄
            ['unclosed-object', `{ key: '${KEY}',`, 1, 26, []],
        ]
        for (let [name, content, lineNumber, columnNumber, bans] of rows) {
            let { fd } = mkCase(`parse-${name}`, content)
            checkErr(catchIn(fd), fd, MSG_PARSE, { code: 'E_INVALID_JSON5', lineNumber, columnNumber }, bans)
        }
    })

    it('空檔、只有空白、只有註解、只有BOM: 同內容不是合法JSON5, 不當成沒有設定', () => {
        let rows = [
            ['empty', '', 1, 1],
            ['blank', ' \n ', 2, 2],
            ['comment', '//x', 1, 4],
            ['bom-only', '\uFEFF', 1, 2],
        ]
        for (let [name, content, lineNumber, columnNumber] of rows) {
            let { fd } = mkCase(`blank-${name}`, content)
            checkErr(catchIn(fd), fd, MSG_PARSE, { code: 'E_INVALID_JSON5', lineNumber, columnNumber })
        }
    })

})
