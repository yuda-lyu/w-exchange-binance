# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 2026-11-03 bf297:逾時、重試與下單狀態未知之修正

- **`retries` 是總送出次數**:`@binance/common` 之 `retries:N` 不是重試次數,`retries:1` 只送 1 次且失敗拋無類別 `Error`;要拿到有類別之 `NetworkError` 只能 `retries:0`.
- **`timeout` 是閒置型**:回應滴入可超過,不是總時長.
- **SDK 之 `axios.defaults.baseURL` 優先於 basePath**:測試若靠它導向假伺服器,測不到端點選擇,故改以 `basePath` 指向本機;`validateTLSUrl` 於 2.4.5 未被呼叫,http 可用,升版若啟用要改走本機 https.
- **假伺服器之斷線用 `req.socket.destroy()`**:立即得 `NetworkError`,比真實逾時(每次 3 秒)快;真實逾時只留代表性案例(T01、T02、T05、T06).修前對照時 reset 不足以重現 -1021(年齡不到 5 秒),改斷言「時間戳每次不同」即可分辨.
- **約 8 秒之回查案併到 `before` 並行**:情境以 API key 隔離,同檔 17 案約 10 秒跑完;Mocha 不用 `--parallel`.
- **eslint `--fix` 會移除 BOM**:根目錄 `g_*.mjs` 有 BOM,`--fix` 不只動格式;只跑 `src test`,範例檔改完不要 `--fix`.
- **`-2013` 不等於不存在**:algo 剛下單後 queryAlgoOrder 可 -2013 達 1.3 秒;撤單後可 NEW 約 0.5 秒;`openAlgoOrders` 首查即反映.故先查 open,單筆查詢要輪詢.
- **不重送進場單之防線有三層**:同程序在途 Set、送單前閘、呼叫端落盤;前兩層都擋不了跨程序同時重呼叫,不要宣稱已消除.
- **錯誤分類之 `source` 預設不得是 network**:只有 `source:network` 能走到「未執行」之定論,未知類別誤標 network 會把已執行當未執行.
- **只在特定站點成立之碼(-2011、-4046、-4059)不得在分類函數裡給 notExecuted**:外審抓到進場站收到 -2011 被判確定未執行;語意交站點依 kind 處置,分類本身一律未知.
- **同 ID 查單回最新一筆,其終局不代表本次**:補掛前舊單 CANCELED、本次在途時會誤判 notPlaced;以 `createTime` 與本次送出時刻比對,無時間欄就不下結論.
- **`execState` 要回答呼叫端下一步**:`TDID_USED` 回 notExecuted 看似正確(本次沒送),呼叫端卻會換新 ID 重下而加倍;改 unknown 並另帶 `sentThisCall:false`.現貨 OCO 被拒同理,整筆是 executed,OCO 另列.
- **浮點截位會少保護**:`Math.floor(0.29*100)` 得 28;成交量一律以十進位字串截位.
- **測試舊單與成功路徑混用**:補掛前置查詢會先吃掉注入序列之第一項,以 filter 限定該腳並先放行前置,不要靠順序碰巧.
- **外審有效**:程式與測試全綠(含變異前)時,兩位外審仍找出 8 條以上高嚴重度屬實缺陷;金額相關之封裝不要以全綠當完成.
- **SDK 跨主版號升級先看執行碼差異,不看型別檔**(2026-11-09 spot 32→34、derivatives 37→39、common 2.4.5→2.5.2):`npm pack` 舊版解到空夾(Windows 路徑含 `C:`,`tar` 須加 `--force-local`)後 `diff` 新舊 `dist/index.mjs`——spot 只剩版本號、文件與列舉常數,derivatives 只有 `getIncomeHistory` 之 `page`、`allOrders` 不再斷言 `symbol`、`modifyOrder` 增 `reduceOnly`,common 只有 `NetworkError` 多帶 `transportCode`.列舉皆純常數、無執行期驗證,`CANCEL_ONLY` 不會令 SDK 拋錯,風險只在本套件自己之判定;`symbolStatus` 是 spot 市場資料之請求參數、`executionReport.N` 是 WebSocket 事件,本套件皆未用;棄用者是 `orderOco()`(REST)與 `orderListPlace()`(WebSocket),本套件用之 `orderListOco`、`orderListOtoco` 非棄用.`allOrders` 之 `symbol` 不再由 SDK 把關,空 symbol 之唯一防線是 `getBinaClient` 入口.common 2.5.2 起 `retries>0` 耗盡改拋 `NetworkError`(2.4.5 為無類別 `Error`),本套件 `retries:0` 不受影響;`validateTLSUrl` 仍未被 REST 路徑呼叫.
- **測試鎖有獨佔者排隊時等待很長**:本輪單次等 40 分;把「全套、修前對照、差異、變異」合成一支腳本一次排隊,比分次排省時間,腳本於取得鎖時才讀當時之程式與測試.

## 2026-11-18 Gitea #177:以單位數定量(`opBinaContractMarketUnits`)

- **打包檔之 external 與動態 `import()`**(rollup 4.67.5、w-package-tools 1.1.28 之 `rollupFiles`,UMD):`external` 以字串全名比對,深層子路徑須逐字列出;列入後 UMD 產物保留惰性之 `import("w-trade-backtest/src/…")`(不進 factory 參數、不內聯),`require` 載入打包檔後於 Node 24 以原生 `import()` 自打包檔所在處往上解析 `node_modules`.只列 `calcBaseUnitQuantity.mjs` 不夠:`buildBaseUnitNotional.mjs` 以相對路徑匯入它,未列者連同其相依被內聯,成「判定為快照、計算為已安裝檔」.
- **打包之驗證作法**:`gDistRollup.mjs` 之複本只改 `fdTar` 為 `./tmp/…`;擺放 `./tmp/<夾>/<名>/node_modules/{w-exchange-binance/dist/<打包檔>, w-trade-backtest/{package.json, src/…}}`,ESM 解析找到最近之 `w-trade-backtest` 即停,只放 `package.json` 即模擬「不含該檔之版本」(不必動已安裝之套件);包裝檔內記 `import.meta.url` 並改其結果(如單位數加倍),新入口之送出數量隨之即證取用已安裝之檔.2026-11-18 四擺放(包裝、缺檔、無預設匯出、缺 build)皆合:舊入口各 0.007 照常,新入口依序為 0.016(加倍)、三者於任何請求前拋 unavailable.
- **`buildBaseUnitNotional` 之可計算性為「以價格 1 試算」**:與提出端之「名義門檻恰由最小數量滿足之價格」不同;價格 1 不可計算者(步長極小)於實際價格或可計算,仍拒(與回測套件一致).其訊息以單一名稱涵蓋 `rule` 與 `buffer`(`invalid <name>.rule.<欄>`、`invalid <name>.buffer`、`invalid <name>: step count k …`),故由 st 轉成之規則與商品資訊之規則之欄位訊息無法由它給出,欄位檢測留在 `getContractRule`、`getContractRuleFromSymbol`.
- **能使「最小合法數量之試算失敗而價格 1 之判定照過」之規則**:須價格 1 之格數在安全整數內、而名義門檻不起作用之價格(`2 × minNotional × (1 + buffer) ÷ stepSize`)下名義溢位,例 `{ stepSize: 2e284, minQty: 2e299, minNotional: 1e300 }`(緩衝 0);提出端之例 `{ stepSize: 1e-15, minQty: 1, minNotional: 1e300 }` 於價格 1 即被判不可計算,已不能鑑別該分支.
- **`git archive HEAD` 解出之檔為 LF,工作樹為 CRLF**(`core.autocrlf=true`):以 `diff -rq` 比對全部不同,須 `--strip-trailing-cr`.README 為 CRLF,以腳本插入區塊時轉 CRLF,Edit 工具之新行為 LF.

## 2026-12-04 日期處理改用 wsemi(R-DATE)

- **本套件沒有自寫之曆法運算**:`src/` 之時間運算只有經過時間(逾時、視窗、腿齡、7 天查詢窗)與注入之 `ott` 之轉換／格式化;可改者是 `src/ott.mjs` 之台北「現在」字串,與連外測試以 `ott().subtract(3,'day')` 取區間一處.
- **dayjs 之 timezone 外掛隨主機時區**(1.11.23;以 `env.TZ` 之子行程、2025 年逐半小時對 `Intl` 探測,Apia 另取 2011～2012):`ott(毫秒).format()` 在紐約、哈瓦那、倫敦各偏 2 個半小時、Lord Howe 1 個、Apia 52 個(含整日跳過之日);`ott(字串).valueOf()` 只在倫敦偏 16 個半小時(各 1 小時),成因在 `dayjs/plugin/utc` 之 `valueOf` 以 `$localOffset || getTimezoneOffset()` 取本地偏移,本地偏移為 0 時退回位移後時刻之偏移.台北、UTC 主機皆 0 差.只看 `format` 會以為查詢起訖(`valueOf`)不受影響.
- **多時區驗證用 node 子行程之 `env.TZ` 並斷言 `getTimezoneOffset()`**:一個子行程以可改之假時鐘跑多個瞬時(`test/tools/ottNowRunner.mjs`),七個時區只起七次.
- **wsemi 升版之打包差異可用同一組打包設定比對**:`toolg/gDistRollup.mjs` 之複本改 `fdTar` 到 `./tmp/`,改前先打一份;兩份依 `; { }` 斷行再 `diff`.1.9.95 → 1.9.97 只差 `isfun` 一處(改 `typeof`:async generator 函數與已撤銷之函數 Proxy 由 `false` 變 `true`,`ott` 之入口檢查因此放行這兩種).
- **時鐘與日期加減之測試要含兩類瞬時**(外審植入、原 13 案全綠):跨秒前 1 毫秒(分辨「捨去」與「四捨五入至秒」)、年份 0～99(分辨 `addDay` 與 `Date.UTC` 自寫).固定瞬時皆整秒、年份皆近代者抓不到.
- **`istime` 通過不代表 `ott` 照樣解讀**:年份 0000～0099 之字串通過 `istime`,本套件之 `ott`(dayjs)解讀成 1900～1999;字串輸入之檢測值與使用值要一併核(歷史查詢起訖).
- **改前基準要在寫新測試檔之前起跑完**:mocha 起跑時一次載入全部測試檔,子行程類測試則在執行當下重讀 `src/`,基準跑完前不改 `src/`、不升相依.

## 2026-12-04 改引用回測套件之 `ott`、刪 `src/ott.mjs`

- **`src/` 本身不匯入任何時間函數**(只用呼叫端注入之 `ott`),刪複本只動範例腳本與測試之匯入(`git grep -n "ott\.mjs"`);打包檔不含 `ott`,刪檔不影響 `dist`,但深層匯入 `w-exchange-binance/src/ott.mjs` 之下游會斷(README〈Breaking changes〉).
- **舊 `ott` 之主機時區缺陷不只倫敦字串**:毫秒與 `Date` 之 `valueOf()` 在紐約、Lord Howe、Azores 之空窗亦偏(2026-12-04 以 `env.TZ` 子行程對 `Intl` 探測);只測字串會漏.合法輸入之新舊對拍,台北、UTC 主機只在年份 0000～0099 與台北歷史空窗／重疊不同.
- **子行程型測試之成敗要用獨立欄位**:以錯誤訊息字串之真假值判成敗,空訊息之錯誤被當成成功;單案拋錯不可讓子行程崩潰(否則變異以 hook 失敗被殺,看不出鑑別力).
- **時間夾具要帶非 0 毫秒,且同一回應之多個時間欄取不同值**:整秒夾具抓不到截秒,`time` 等於 `updateTime` 抓不到取錯欄(外審植入、原 36 案全綠).
- **鏡像根要換掉相依套件時**,於鏡像內放 `node_modules/<套件>/`(整個 `src` 複本)即可蓋過上層;`npm --prefix <夾> install <tgz>` 之 tgz 須給絕對路徑(相對路徑依呼叫端 cwd 解讀).
- **wsemi 1.9.99 起 `istime` 不再匯入 `_dayjs`**,本套件打包檔 390,121 → 385,066 位元組;`isfun` 等閉包 60 檔中有程式改動 5 檔(`_pmMarkHandled`、`_pmReadItems`、`_tz`、`genClockTZ`、`istime`),`istime` 新舊 20 萬組 0 差.

## 2026-12-04 回傳時間欄缺值與範例成交配對

- **`ott(null)` 是現在、`ott('')` 是 `'Invalid Date'`**:回傳欄不可寫 `ott(get(回應, 欄, ''))`(缺欄 → `'Invalid Date'`,`null` → 呼叫當下之時間,看似有效);一律經 `src/formatBinaTime.mjs`.
- **SDK 之 JSON 解析(`json-with-bigint`)把超出安全整數之整數字面轉 `BigInt`**:假伺服器回 `1e20` 到不了 `ott`;測「超出 `Date` 範圍」要用 8.64e15～2^53 之間之值(如 `8700000000000000`),否則「`'Invalid Date'` 轉空字串」之變異存活.
- **algo 單與普通單之 ID 是兩個號段**:歷史回傳之 algo 單 `orderId` 為 `algoId`,觸發後成交之 `orderId` 為 `actualOrderId`;配對夾具要讓 `algoId` 與別筆成交之 `orderId` 同號,且已觸發與未觸發各一張,否則「兩種鍵都映射」之變異存活.
- **總額斷言對歸錯組不敏感**:舊範例把成交配給錯的 tdid,總淨損益照樣相同(修前即綠);要逐組斷言.
- **實跑讀設定檔之範例腳本**:`getSettings` 以 cwd 讀 `./settings.json`,以 `test/_tmp/<案>/` 放只含假金鑰之設定當 cwd,另以 `--import test/tools/binaNetGuard.mjs` 擋非本機連線;假伺服器在本程序時要用非同步 `spawn`.

## 2026-12-08 升 spot 35.0.1、derivatives 39.0.7、common 2.5.6

- **SDK 實際載入之 common 不一定是根目錄那一份**:升版前根為 2.5.5,spot 與合約各巢狀 2.5.4,升版後才併為一份;比對基準以 `npm ls @binance/common` 所示者為準.
- **`index.d.ts` 之 REST 型別常帶 `$1` 後綴,不帶後綴者是 WebSocket 版**:以 `\w+` 取型別名會取到 WebSocket 版而誤報合約 `newAlgoOrder` 有差(實際 REST 版未變).
- **mocha 之 JSON reporter 遇失敗斷言之實際值與期望值型別不同且其一為 `BigInt` 時自身崩潰**(離開碼 0、無結果檔、無輸出;兩者皆 `BigInt` 則正常),`npm test` 之 spec reporter 正常;值為 `BigInt` 者用 `assert.ok(a === b, '固定訊息')`.
- **大版號升級而執行碼幾乎未變**:spot 34.1.1 → 35.0.1 之 `dist/index.mjs` 只差版本字串與註解,破壞性變更在型別與文件;型別比對之外以新舊相依樹對拍請求與回傳(30 情境 71 請求,0 差).
