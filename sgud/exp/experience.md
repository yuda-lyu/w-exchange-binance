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

## 2026-12-12 下單參數於送單前嚴格判定(R-ORDERPARAM)

- **wsemi 之寬鬆判定收 `Infinity` 與 `'0x10'`**:`isp0int`、`isint`、`isnum` 皆收,`cdbl('0x10')` 得 16;小數位數一律以 `iseint(v, { min, max })` 判定(不收 `Infinity`、`'0x10'`、`BigInt`、包裝物件;收 `' 3 '`、`'3.0'`、`'1.5e1'`、`'+3'`),判定後用 `Number(v)`.數量與價格以 `isenum`(不收 `'0x10'`、`'Infinity'`、`''`、`' '`).
- **wsemi `dig(v, idig)` 之 `idig` 無效時靜默以 0 位格式化**:`dig(1.5,'0x2')`、`dig(1.5,Infinity)`、`dig(1.5,150)` 皆得 `'2'`;小數位數若未先嚴格判定,錯值不拋錯而是送出被捨入之數量.
- **`@binance/common` 2.5.6 對數字型參數展開指數形,字串原樣送出**:REST 組請求時對 query 與 body 參數呼叫 `normalizeScientificNumbers`,只展開 number 型(`5e-7` → `'0.0000005'`),字串型 `'5e-7'` 原樣.故 MarketEntry(`cdbl(qty)` 後為數字)修前即送一般十進位;PlaceProtection(原樣字串)才須自行轉換.修前紅測試在修前版綠時,先查缺陷是否真的存在,不是改測試將就.
- **基準全套跑在 HEAD 之鏡像**:工作樹已有本輪改動時,以 `git archive HEAD` 解出之鏡像跑改前全套(相依向上解析至 repo 根之 `node_modules`).測試閘之排他鎖排隊中途停止會留下殘留鎖,以閘工具之回收殘留指令收回,不手動刪鎖目錄.
- **變異工具就地改寫 `src/`,其執行期間不可由 `src/` 取原碼**:同時跑之等價對拍腳本讀到當下之變異,得出「原碼對有效輸入回空字串」之假差異.對拍之原碼與變異碼一律由變異工具之改前備份(輸出夾之 `orig/src`)建鏡像,並先以規格之已知值自檢原碼(如 22U、價 3000、3 位得 `0.007`),不符即中止.
- **存活變異之分辨**(本輪 214 項存活 12):`hasNotional` 之 `> 0` 改 `>= 0`、`> -1`、`&&` 改 `||` 三項等價——`uTrade > 0` 且 `P × k > 0`,`notional ≤ 0` 生效與否皆無可觀察之差;但 `> 0` 改 `> 1` 與 `uTrade` 之 `gt: 0` 改 `gt: 1` 為缺口(既有案之金額與門檻皆大於 1),補 0～1 之值後殺死.`toPlainNum` 之負號分支套件內無呼叫端走到(皆先判大於 0),仍屬函數之契約,以單元案補;其 `p < 1`、`p > ds.length`、`slice(0, p)` 之邊界變異為等價(邊界上補 0 個字元).`uTrade < st.uTrade` 改 `<=` 為缺口(無恰等於之案).等價皆以 10～20 萬筆隨機對拍差異 0 為證,並以同批之缺口變異為正對照(須有差異).

## 2026-12-12 升 spot 35.0.2、derivatives 39.0.8、common 2.5.7

- **變更紀錄只寫一句(spot 35.0.2「Resolve security vulnerabilities」)時,以新舊發布包逐檔比對取代猜測**:`npm pack` 兩版後逐檔 `cmp`,spot 之 `dist/index.mjs`、`index.js` 只差版本字串,`index.d.ts`、`chunk.mjs`、README 相同,`package.json` 只差版本與 common 釘版,sourcemap 只差內嵌之 `package.json`;故安全修正不在發布包內,不臆測其內容,如實記「發布包無差異」.
- **以行號界定 REST 區**:common 2.5.7 之 `dist/index.mjs` 第 1～1026 行與 2.5.6 逐位相同,其後之差異全在 `WebsocketCommon`、`WebsocketAPIBase`、`WebsocketStreamsBase`;REST 關鍵函式(`RequestSigner`、`buildQueryString`、`normalizeScientificNumbers`、`httpRequestFunction`、`sendRequest`)與錯誤類別皆在該區內.判「REST 路徑未變」要用此種可重驗之界線,不以「CHANGELOG 只提 WebSocket」為據.
- **派工稱「只升 common 釘版」未必全對**:derivatives 39.0.8 實際另有註解與選填型別 `TW_EQUITY?`(只在 `tradingSchedule` 之回應型別);判 `.d.ts` 之非註解差異要逐 hunk 看,不以「只有註解」帶過.
- **對拍工具入包**:前次之對拍腳本隨 `./tmp/` 結案而刪,本次須重寫;改放 `test/tools/sdkTreeDiff/`(`mkTree.mjs` 複製樹、`runScenarios.mjs` 跑 56 個情境、`cmpRuns.mjs` 比對與自檢、`runSuite.mjs` 記錄全套之請求),並以 `api-binaFakeSdkTreeDiff.test.mjs` 守其自檢.
- **對拍之記錄點在假伺服器端**:掛 `http.Server.prototype.emit` 記請求之原始標頭序列、本文與回應,不改請求處理;SDK 之 user-agent 含 `@binance/<套件>/<版>`,新舊樹必不同,比對時只把版號換占位並另列各側版號,套件名與其餘標頭逐字比.簽章值隨時戳而變,不比簽章值,改以假密鑰重算 HMAC(161 筆全符,`sigOk` 納入比對).
- **對拍工具之鑑別力**:`--selfcheck` 植入 12 種變異(少一個請求、少一個情境、多一個請求、改查詢數字、改標頭、改回傳數字、改回應數字、換次序、改套件名、簽章不符、少一個標頭、改狀態碼)須全判不同;同樹兩次互比 0 差才採信新舊互比.
- **整檔對拍首次比對即遇同樹雜訊**:`runSuite.mjs` 對 `api-binaFakeOrderParams` 之舊樹與新樹互比出 5 項差異,全是 `opBinaContractMarketEntry` 自產之委託單號 `me-<毫秒>-<genID(8)>` 之隨機 8 碼(固定單號之 56 個情境不會遇到).處置:比對器只遮此一形狀(前綴、毫秒位置、碼長 8、字元集 0-9A-Za-z 皆須吻合),自檢另加三案——隨機碼不同須判相同(正向)、碼長 7 須判不同、前綴 `xe-` 須判不同(負向)——當時共 16 案(後續整套對拍再加,現為 21 案,見下);遮蔽後再比,新舊 0 差.教訓:對拍之正規化遮蔽依輸入而增,新輸入來源一律先做同樹互比再採信,不於看到差異時整批放寬.
- **整套對拍之三類差異與判讀**(各樹整套約 2 萬請求):①測試自己組之編號含毫秒或 pid(`tdid-res-<毫秒>_…`、`rt-<pid>-…`;毫秒後緊接底線時 `\b` 不成立,改以「前後非數字」為界)——各窄遮一種並加自檢;②輪詢次數隨負載而變(同一棵樹跑兩次即有 346 組請求數不同,多出者全為唯讀 `GET order`/`GET algoOrder`),比對器改為「短側須為長側之子序列」才歸「僅請求數不同」,否則歸內容不同(自檢 M19:多一個請求且另一請求被改須判內容不同);③簽章核對有一筆不符,來自刻意以 `apiSecret: 'x'` 建客戶端之測試案,新舊相同.判讀順序:先看「內容不同」須為 0,再看僅請求數不同者之種類與方向是否與同樹互比相同.自檢現為 21 案.
- **樹內之測試與本庫之測試須串行,`quiet-run --lock` 不保證互斥**:該鎖以 `--cwd` 所屬套件計,對 `./tmp/<樹>/` 下之複本(`--cwd` 指向該樹)與本庫根是兩把鎖;兩邊同時跑會搶假伺服器之固定埠 8297,現形為 `EADDRINUSE`(本輪一次最終全套因此 22 案失敗,埠釋放後重跑 444/18/0).作法:樹內與本庫之測試寫在同一個腳本內依序執行(每次各自 `quiet-run --lock`),不分頭背景起;起前以 `netstat -ano | grep :8297` 確認埠已空.
- **複製樹須含測試會讀之根目錄檔**:舊樹第一次整套有 2 案失敗(讀 `README.md`、`toolg/gDistRollup.mjs`),新樹有 1 案(讀 `sgud/rule/rulebook.md`),皆因複本缺檔而非 SDK;`mkTree.mjs` 已補複製 `README.md`、`sgud/`、`toolg/`.建樹後先跑一次整套確認全綠才當對拍之基準.
- **`npm i` 之副作用**:會在 `package.json` 末尾補換行,並把 `package-lock.json` 根之版號同步為 `package.json` 之版號(HEAD 之鎖檔根為 1.0.92 而 `package.json` 為 1.0.93);本輪還原此二項,使差異只剩三個 SDK.另 npm 12 之 `install-scripts` 警告(`@parcel/watcher`)為既有套件之常駐警告,本次未重裝它(`changed 3 packages`).
- **舊樹須於升版前複製**:`node_modules` 約 254 MB、687 個套件,複製約 40 秒;升版後才想比對舊版時只能另裝舊版,故升版前先 `mkTree`.

## 2026-12-12 規則帳本拆檔與送單之十進位計算(排程第 1106 項,R-ORDERPARAM-07)

- **帳本拆檔以機械方式驗「只搬移」**:原檔非空行之多重集合須逐行出現於新檔(缺 0),新檔多出之非空行逐一列出(只限各分冊之標題與一行說明、主檔之索引表);節(`## `)之標題與數目相同;行尾同來源(本庫之 sgud 為 LF).驗證腳本另以六種變異自驗(原樣、改一字、少一行、多一行、改 CRLF、重複一行),前五種須判為不同.拆檔後有一個測試讀 `sgud/rule/rulebook.md` 找常數之字樣而轉紅(字樣已搬到分冊),改為合併讀 `rulebook*.md`;拆檔前先 Grep 測試目錄之 `rulebook` 字樣即可預先列出.
- **浮點截位少 1 個步長之形狀**:`Math.floor(a / b * 10 ** d)` 於商恰落在步長上時,浮點之商常略小於真值(8.70 ÷ 30 × 100 = 28.999…),截位少 1;同理 `(1 ± r) × p` 之積恰為半數時(105 × 1.001 = 105.105)浮點落在半數之下,四捨五入捨錯邊.`Math.round(Number(v) * 1e8)` 於 v 約 ≥ 3.36e7 時偶差 1.系統搜案法:以 BigInt 判「恰落在步長上」(`uTrade × 10^d` 為 `price` 之整數倍)再比修前寫法,於 2 位小數之價格 1～60、金額 6.00～20.00 中各位數取前 3 組即得;隨機之一般輸入幾乎碰不到(對拍 840 個隨機情境 0 差),故界上之案須以構造或搜尋取得,不靠隨機.**反向亦有**(外審指出後構造):商不落在步長上而與步長之差小於浮點誤差時,浮點之商被捨入到步長上,截位**多 1 個步長**(10.00000011 ÷ 10.00000001 取 8 位,舊為 `1.00000001`,精確為 `1.00000000`);構造法:取 `p` 之尾數 q(與 10 互質)、N ≡ q⁻¹ (mod 10^d),令 `u` 之尾數 = (N × q − 1) ÷ 10^d,則精確商 × 10^d = N − 1/q;q × N 須大於約 5e15 才落在浮點誤差內(隨機 80 萬組 0 例,構造法前 6 組即得 5 例).積貼近半數者同理(`r` 為 `'0.00004999999999999999'`、價格 100.00,舊送 `100.01`).
- **wsemi `dig` 之兩段**:lodash `round` 以字串之指數搬移(十進位精確,恰為半數者向 +∞),再以 `toFixed` 輸出;`toFixed` 於位數 ≳ 17 時印出二進位展開之末位(`dig(0.1, 20)` 為 `'0.10000000000000000555'`)、≥ 1e21 時為指數形.取位本身可沿用,算式(乘除)不可先浮點再 `dig`.
- **修前紅取 `git archive HEAD src` 之鏡像**:鏡像置於 `./tmp/` 下,裸名匯入向上解析至本庫之 `node_modules`(同一份,無須建連結);新增之具名匯出於測試以命名空間匯入(`import * as cop`)取用,修前版缺匯出時為 `TypeError … is not a function`(列為「新匯出不存在」,與斷言失敗分列),不使整檔載入失敗.
- **送出內容之前後對拍以假伺服器記全部請求**:同一批情境(固定之界上案＋固定種子之隨機一般輸入)分別對鏡像與工作樹跑,記每個情境之全部請求(鍵與參數,去 `timestamp`、`signature`)與回傳;比較器先以「多一筆請求、少一筆請求、改一個數字、同份自比」自驗,再以獨立之 BigInt oracle 核對新版送出之值,並判每個差異是否落在界上.兩棵樹共用固定埠 8297,須串行.
- **交易規則之精度(丙)之評估要點**:合約 `exchangeInfo` 之 `pricePrecision`、`quantityPrecision` 文件明載不得當 `tickSize`、`stepSize` 用,須取 `filters` 之 `PRICE_FILTER.tickSize`、`LOT_SIZE`／`MARKET_LOT_SIZE.stepSize`;權重依已安裝 SDK 之註解:現貨 `exchangeInfo` 為 20(IP)、合約 `exchangeInformation` 為 1(IP);步長未必為 10 的負整數次方(如 0.5、0.25),十進位截位須改為「步長之整數倍」而非「d 位小數」.未裁示前不實作.
- **變異存活之等價證據分兩層**:改寫純函數內部者(`decOf` 之 `s < 0`、`parseInt` 之基數、`slice` 之起點、預設參數)以函數層對拍(由變異工具輸出夾之 `orig/` 建鏡像,原碼先以規格值自檢,並以同處被殺之變異為正對照);改寫呼叫處之守衛者(`opBinaSpotMarket` 之 `uCost > 0 && price > 0`)以呼叫層對拍(經本機假交易所比 outcome 與送出之參數)——`orig/` 只含被變異之檔,呼叫層之鏡像須以已還原且與 `orig/` 逐位相同之完整 `src/` 建.`uCost > 0` 於零成交已先拒之後為 `price > 0` 所涵蓋(放寬者不可觀察,等價);`price > 0` 之獨有作用只在均價之浮點值下溢為 0(成交量 `1e+300`、成交金額 `1e-300`),補案即殺.`decOf` 之指數須帶正負號(`'1e1'` 拒、`'1e+1'` 收),使 s 恰為 -1 之語料要寫 `'1e+1'`.
- **BigInt 字面值使發布流程之 jsdoc 崩潰**:`let DEC_ONE = { m: 1n, s: 0 }` 這類頂層物件字面值,jsdoc 取其值時以 `JSON.stringify` 序列化而拋 `Do not know how to serialize a BigInt`(離開碼 1,發布流程第 3 列即停);函數內之 `10n ** …` 不受影響.頂層物件內一律寫 `BigInt(1)`(與 `calcContractQuantity` 既有寫法一致).改 `src/` 後依 `script.txt` 實跑 `./node_modules/.bin/jsdoc -c .jsdoc`(輸出導至 `./tmp/`)再交件;本輪由主控之 check-run 抓到後修正.
- **Git Bash 之 `grep -c $'\r$'` 不能判換行**:實測對 0 個 CR 之 LF 檔亦計得全部列;判換行改以 node 讀位元組計 CR 與 LF(或 `od -c` 看首列),再與 `git show HEAD:<檔>` 之位元組比對.本庫工作區之檔為 LF(本輪未改之 `src/`、`test/tools/`、`package.json` 亦然;README 為 CRLF),`core.autocrlf=true` 使 `git diff` 對 LF 檔印「LF will be replaced by CRLF」之警告,非本輪所致.

## 2026-12-12 交易規則注入與取位為 0 即拒(排程第 1111 項,R-ORDERPARAM-08)

- **步長倍數 ≠ 小數位數**:交易所之步長可為 0.5、0.25、5(非 10 之冪),數量與價格取位須為「步長之整數倍」:步數 `k = ⌊a ÷ (b × step)⌋`(價格為四捨五入),值 = `k × step`,以步長之小數位數格式化(`'0.0100'` 先去尾端 0 為 `'0.01'`);步長為 10 之負冪時與位數寫法逐位相同,以此為與規則 7 之銜接測試(單元測試對隨機 3000 組斷言).單一實作沿用 `decDivInt`(位數取 0),不另造除法.
- **先以獨立有理數 oracle 立測試**(`test/tools/decOracle.mjs`:`gcd` 約分之 BigInt 有理數,與被測碼之「放大再整除」分解不同):步長倍數之固定案(100.3 取 0.25 ⇒ 100.25;止盈 104.26 取 0.25 ⇒ 104.25;止損 98.245 取 0.25 ⇒ 98.25;恰為半數者進位)與隨機案各自對 oracle;oracle 先以人工算之定值自檢.
- **隨機案須有前提斷言**:取位為 0 之案在大步長與小價格下才出現,初版隨機語料之「取位為 0」案數不足(2 組),測試之前提斷言即失敗而非靜默通過;調整分布(三成取不足 1 之值、價格取 10^(-2~2.5))後方足.`minNotional` 之隨機案亦須使「不足」與「足夠」皆有(原金額與價格量級使不足僅 5%).
- **`isenum` 對指數形之判定為浮點**:`'1e-400'`、`'1e400'` 因浮點下溢或溢位而無效,`'5e-324'` 有效而展開為 324 位小數;`iseint('3.0')` 為有效整數(位數 `'3.0'` 照收,測試之無效樣本用 `'3.5'`).展開依 `toPlainNum`,故 `'1e-8'` 為 `0.00000001`.
- **現貨市價之止盈止損價取位為 0 之處置**:均價於買入後才知,故歸 `BUY_UNPROTECTABLE`(原判定式 `cdbl(quantity) > 0 && uCost > 0 && price > 0 && isenum(cqq)` 之後再算兩個價格並判非 0;`cqq` 非有效數字時不得先算價格,否則拋原生錯誤).數量為 0 之判定由 `cdbl(quantity) > 0` 改為 `!decIsZero(quantity)`(字串判定,步長極小時 `cdbl` 會下溢為 0 而誤判).
- **合約市價之 `reason` 分流**:數量計算與止盈止損價之計算在同一 `try`(任何拋錯皆 `quantityInvalid`),取位為 0 不是拋錯,故於 `try` 之後另判並設 `protectPriceInvalid`、`notionalInsufficient`;依單位數之 `opt.rule` 數量再截位至 `symbolRule.stepSize` 者,截位為 0 於 `try` 內拋(同 `quantityInvalid`).
- **「買入前以報價預測均價」之評估**(現貨市價止盈止損價取位為 0;本版不做,待裁示):

| 方案 | 額外請求 | 預測與成交之差 | 誤拒 | 漏拒 | 新失敗模式 | 結論 |
|---|---|---|---|---|---|---|
| 現況:買入後判,歸 `BUY_UNPROTECTABLE` | 0 | 無(用成交均價) | 0 | 0 | 無 | 已買入而未受保護(`execState:'executed'`,呼叫端須接手) |
| 買入前取最新價(`ticker/price`)預測 | 1 次 GET(權重依官方文件,本版未驗證) | 最新價與買入均價之差 = 最新成交價與賣一之差 + 滑價;買入均價 ≥ 賣一,故預測偏低 | 預測為 0 而實際不為 0:只發生於價格落在「取位為 0 之臨界價」上方一個價差帶內,帶寬為相對價差 s,機率 ≈ s ÷ (價格軸跨越之數量級 × ln10);s ≤ 1%、跨 3 個數量級時 ≈ 0.14% | 預測不為 0 而實際為 0:最新價高於臨界而均價低於臨界,買入均價 ≥ 賣一而最新價可高於賣一,故存在,不可能被預測排除,仍須保留買入後之 `BUY_UNPROTECTABLE` | 取價失敗(逾時、限流、價格過時)之處置須另定(失敗即拒會擋買入;失敗即過則預測形同無);價格為 0 或缺欄 | 不採:臨界價須 `tickSize` 與價格同量級才碰得到,於交易所之 `tickSize` 為準之情形價格恆 ≫ 臨界(交易所之跳動單位約為價格之 1e-3～1e-7),只在位數設定有誤(如 2 位對 0.0049 之標的)時才發生,該情形改給 `opt.symbolRule` 即解;預測不能取代買入後之判定 |
| 買入前取賣一價(`bookTicker`)預測 | 1 次 GET | 賣一為市價單之起始成交價,均價 ≥ 賣一,預測偏低而不偏高 | 同上但價差帶僅為深度造成之滑價,更窄 | 均價 ≥ 賣一 ⇒ 預測不為 0 則實際均價亦不為 0,**不漏拒**(逾買單深度吃到更高價者只會更高) | 同上;賣一缺(無掛單)須拒 | 較上列佳,仍不採:同樣只在位數設定有誤時有用,多一次請求與一種失敗模式 |
| 呼叫端給參考價(`opt.refPrice`,不請求) | 0 | 呼叫端自負(多為其策略所用之報價) | 同上 | 同上 | 新選項與其驗證(`isenum`、與買入無關之價格) | 可行,但新增對外選項,不在本輪範圍 |

  推薦:**維持買入後判定(現況)**,並以 `opt.symbolRule`(`tickSize` 取自交易所)使位數設定有誤之情形不再發生;若日後要預測,取 `bookTicker` 之賣一價(不漏拒)、取價失敗時不拒(退回買入後判定)、只拒「預測為 0」者.以上為推演與機率估算,未以實測之價差分布驗證.
- **外審提出之「某欄之邊界與別欄不同」須先以實跑核實再改文件與測試**:外審稱 `minNotional: '1e-400'` 應有效(下界為 `min: 0`、含 0),據以先改文件與測試;實跑 `isenum('1e-400', { min: 0 })` 為無效(wsemi `isenum` 對「非零字面值下溢為 0」一律判無效,不分 `min`／`gt`),改動遂還原——該條為誤報.先跑一行實測、再動手,省一輪來回.
- **`readSymbolRule` 之讀取只一次**:以 `Object.defineProperty` 之取值函數計各欄讀取次數(`tickSize`、`stepSize`、`minNotional` 各 1),證「檢測之值即使用之值」(防取值函數於二次讀取回不同值);讀取即拋錯之物件另以固定訊息拒.
- **依金額定量之 `minNotional` 早檢以 `uTrade` 為準**:早檢於標記價之前,只能用 `uTrade`;`st.notional` 之補量(數量不足一個名義時補 1 個步長)不計入,故 `st.notional` < `minNotional` 且 `uTrade` 介於兩者之間者被拒.此為設計(補量語意只屬 `st.notional`),已入 README 與帳本並以測試釘住.
- **HEAD 鏡像之換行**:`core.autocrlf=true` 下以 `git archive HEAD` 取得之鏡像為 CRLF、工作樹為 LF;對拍與修前紅以鏡像跑時,內容只差換行,不影響行為;逐位比對原始碼須先正規化換行.
- **對拍(送出內容)之分類要含「取位為 0 之預期拒收」**:未給 `symbolRule` 時唯一許可之差異是取位為 0 之新拒收;分類式須逐入口寫判定(SpotMarket 不在拒收之列,其差異只可能是 `BUY_UNPROTECTABLE` 之 outcome),否則隨機語料之零值案被誤歸「未預期」或「在界上」.
- **變異檢查之耗時**:所選 8 個測試檔(125 案)基準約 2 分鐘,假交易所固定埠(8297)須循序;全部候選 583 項(`--max` 預設抽 200),以 `--bail`、`--test-timeout 60000` 縮短被殺者之耗時,本輪取 `--max 150`(種子 954),實跑 58 分鐘(存活者每項約 2 分鐘,占大半).
- **變異檢查之處置(殺 138、存活 11、逾時 1)**:補案 5 項、重跑 5/5 殺(基準 130 案全綠),等價 7 項附對拍.①**同步無窮迴圈之變異不是 mocha 逾時抓得到的**:`decTrim` 之 `while (s > 0 && m % 10n === 0n)` 改成 `||` 使 `m = 0` 時永不結束,整個測試行程懸置至工具之逾時(6 分鐘)而記為 `timeout-sync`;補案為於子行程呼叫並由父行程設 `timeout`(`test/tools/probeReadSymbolRule.mjs`),且該案須直接置於最外層 suite(同一 suite 之案先於其子 suite 執行),先於其後在本行程內呼叫該函數之各案.②防呆分支「補 1 個步長後仍不足」之可達輸入:`uTrade` 之浮點值不小於 `notional`、精確值卻小於(`'10.0000000000000019'` 對 `'10.000000000000002'`),價格 `1e-20`;沒有此類輸入時該 throw 看似不可達而被誤判為等價.③「依 `filterType` 取」之測試夾具不可讓目標 filter 恆在首位:`find(filters, {})` 取首元素,刪掉 `filterType` 之變異即與正確寫法同值;補案為前置一個欄位值不同之不相關 filter 並跑 4 個 filter 之全部排列.④守衛 `price > 0`(均價之浮點值)與十進位取位之零判定看似重複,但 `tickSize` 小至浮點之最小非正規數(`'3e-324'`)時只有它攔得住下溢之均價,補案以 `2.4e-300 ÷ 1e+24` 區分.⑤等價 7 項:`get(opt, 'symbolRule', null)` 之預設值與 `undefined` 同被 `readSymbolRule` 歸為未給(M114);`find` 之預設值 `''` 與 `'x'` 皆為無效(M023~M025);`catch` 內 `o = null` 為冗餘(`o` 於物件字面值完整求值前不會被賦值,M056);`uCost >= 0` 被 `price > 0` 涵蓋(`qtyRaw > 0` 時 `price > 0` 蘊含 `uCost > 0`,M140);`decAdd1(a, sign = 1)` 之預設參數使 `sign` 傳 `undefined` 同傳 1(M147).等價之證據為對拍腳本(以變異輸出夾 `orig/` 建原碼與變異兩份 src 鏡像,同一組含敵意輸入逐項比對回傳值或錯誤訊息,並各附一個必不同之對照變異證明腳本有鑑別力);腳本屬暫存,不入版控.

## 2026-12-26 給了而無效即拋(排程第 1644 項,R-STRICTOPT)

- **新舊對拍與逐點改回不必動套件內之檔,也不必建樹**:以 `node --import <鉤子>` 載入 `module.registerHooks`,把解析到 `src/` 者轉到另一份 `src`(改前副本或植入變異者),並把該份檔內之裸匯入之 `parentURL` 換回套件之 `src/`(否則往上層找相依而可能取到別版).`test/tools/sdkTreeDiff/runScenarios.mjs` 與 mocha 之單檔皆可如此跑,`cmpRuns.mjs` 照用;結束時印轉向次數,為 0 即沒換到.
- **以 `getOptReader` 讀呼叫端之物件前先看它對「物件本身」之處置**:`rd.strict` 對字串、陣列、自訂類別之實例拋錯,且只讀自有鍵、不讀路徑鍵;要保持原有之讀法時(本套件之 `st`、`ids`、`o`),以取值函數(getter)把各鍵包成一般物件再交它,讀取即拋錯亦由它轉為同一訊息;先取值再放入則讀取之原錯誤會漏出.`opt` 本身經裁定改依 dspec V4 後即直接交它,不再包.
- **「每鍵只取一次」以入口為單位**:入口把呼叫端之 `opt` 再傳給其他入口(Residual 之列單、查部位、撤單)時,`forceTest` 每個子操作各讀一次,執行中改變即不一致;改傳本次讀得之值所組之新物件.檢查法:以取值函數計數,跑全部入口,斷言每鍵至多 1 次.
- **`rd.read` 對讀取即拋錯者回 `undefined`**:用於影響下單內容之鍵(`symbolRule`、`maxUnits`、`rule`、`buffer`)即靜默改用預設而照送單;此類鍵一律 `rd.strict`,值之檢測另有函數者檢測式給 `() => true`.
- **收緊識別碼之檢測前,先看本套件自己回傳什麼**:交易所單號大於安全整數時 SDK 回 BigInt,而 `opBinaContractListOrders` 之普通單原樣帶出;把 BigInt 判為無效即等於拒收自己列出之單(整個單物件傳入撤單).凡輸出可再作輸入者,以「列出後原物件傳回」實跑一次,且假伺服器須以整數字面值回大單號(以 `JSON.stringify` 回字串或小單號者測不到).
- **驗單號逐位正確須放誘餌單**:9e18 附近之數字間距為 1024,相鄰單號經 `Number()` 即相同;只斷言「撤得掉」時,請求與假伺服器若都經數值轉換仍會通過.另放一張單號為失真後之值之單並斷言它未被撤,才驗得到.
- **mocha 之 JSON 報告器遇 BigInt 即拋**:`strictEqual` 比 BigInt 與其他型別而失敗時,報告器序列化 `actual`、`expected` 出錯而看不到結果;此類斷言改用 `assert.ok(a === b, 訊息)`.
- **盤點「給了而無效」以執行期記錄**:對每個入口 × 鍵 × 無效值,以取值函數記是否被讀、是否拋、請求次數,新舊各跑一次再比;比只讀碼多得「讀了而不用」者(MarketEntry、QuerySymbol、QueryAccount 之 `st.symbol`).3249 格逐一依序跑逾 5 分鐘未完,並行 60 約 20 秒(各案以 API key 隔離).

## 2027-01-01 讀取設定檔之錯誤訊息與共用判定函數(xb2142)

- **`cause` 不可列舉不等於看不到**:`JSON.stringify` 與展開不含,但 `util.inspect`、`console.log(err)` 仍展開 `[cause]`.原錯誤帶路徑或檔案內容者不附於任何屬性;wsemi `fsReadText` 之結果亦帶此種 `cause`,以 `chkFsResult` 轉成只帶 `code` 之新錯誤.
- **驗「輸出不含某內容」須有對照**:同一判定函數先對 Node 與 JSON5 之原錯誤、帶 `cause` 之錯誤跑一次,確認判得出(路徑有反斜線、正斜線、JSON 跳脫、`file://` 等寫法,漏一種即假綠).`stack` 必含程式碼位置,故禁用字樣取暫存夾之路徑,不取套件根.
- **測讀工作目錄之檔者,換目錄後先斷言再呼叫**:`getSettings` 以 cwd 讀檔,換目錄失敗即讀到套件根之真設定檔.
- **一般物件之判定由「讀標籤」換成「只看原型」(`isobj` 加原型 → `isPlainObj`)之可觀察差異**:帶 `Symbol.toStringTag` 之物件改判為一般物件而走展開複製,其任一鍵(含標籤)之 getter 拋錯即外拋;合法之值全同.曾試把展開改為只取 `units`、`buffer` 兩鍵以免讀到標籤,結果反使判定未變之物件(其他鍵讀取即拋錯、`ownKeys` 陷阱)也由拋錯變成算得出,變動範圍更大,故維持一對一替換.
- **預設值與下游之預設恰相同時,結果比對看不出有沒有明傳**:`BUFFER_DEFAULT` 與回測套件之預設皆 0.1,「不補預設」之改法於數值比對全綠;以 `test/tools/noBaseUnitRun.mjs` 之 spy 模式直接看傳給下游之選項.
