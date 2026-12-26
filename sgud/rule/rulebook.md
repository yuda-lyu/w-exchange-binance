# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

盤點指令一律於套件根以 Grep 工具或 `git grep` 執行;站點表之判準分「已套／未套／刻意不套」.

## 索引

| 檔 | 內容 | 條 |
|---|---|---|
| `sgud/rule/rulebook_request.md` | 請求、錯誤分類、讀取與觀察回調 | R-CLIENT、R-FAILCLOSED、R-ERRCLASS、R-READ、R-TRACE |
| `sgud/rule/rulebook_trade.md` | 回查、進場、保護、取消與殘單 | R-RECONCILE、R-NORESEND、R-PROTECT、R-CANCEL、R-RESIDUAL |
| `sgud/rule/rulebook_input.md` | 入口檢查、下單參數與定量 | R-INPUT、R-STRICTOPT、R-EXCHANGEID、R-ORDERPARAM、R-UNITS |
| `sgud/rule/rulebook_time.md` | 日期與時間 | R-DATE |
| `sgud/rule/rulebook_dev.md` | 範例腳本、SDK 升版相容與測試分層 | R-EXAMPLE、R-SDK、R-TEST |

## 破壞性變更紀錄

見 README〈Breaking changes〉與〈呼叫端義務〉(2026-11-03 bf297).
