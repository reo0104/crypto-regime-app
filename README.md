# HUE 仮想通貨レジーム自動色分けチャート (`crypto-regime-app`)

時系列セグメンテーションライブラリ **HUE (`tshue`)** を用い、暗号資産（仮想通貨）の24時間365日時系列データから相場環境（レジーム：静かなレンジ、上昇トレンド、高ボラティリティ局面など）を**事前設定なしで自動分割**し、ローソク足チャートの背景を状態ごとに色分け表示する Web アプリケーションです。

- **本番アプリ (Vercel)**: https://crypto-regime-app.vercel.app
- **一括確認デモ (URLパラメータ)**: https://crypto-regime-app.vercel.app/?mode=batch&symbols=BTC,ETH,SOL&period=3y&features=standard
- **バックエンド API (Google Cloud Run / `asia-northeast1`)**: https://crypto-regime-api-384471056146.asia-northeast1.run.app

## 主な機能
- **仮想通貨ティッカー自動補完**: `BTC`・`ETH`・`SOL`・`XRP`・`DOGE` 等の素入力や `BTC/USDT`・`BTCUSDT` を自動で Yahoo Finance 形式（`BTC-USD`）へ変換（`BTC-JPY` 等の円建て指定にも対応）
- **単銘柄チャートモード**: TradingView Lightweight Charts v5 によるローソク足・出来高・半透明レジーム背景帯・転換点マーカー（ON/OFF）・直近レジーム継続本数・状態別統計表（インラインラベル編集・2状態マージ＆再集計）
- **一括レジーム確認モード**: 最大10銘柄の相場レジームを一括比較（重複除去・部分失敗許容・並び替え・行クリックで単銘柄遷移・URLパラメータ `?mode=batch&symbols=BTC,ETH,SOL&period=3y&features=standard` 自動解析）
- **24時間市場向け足種・JST表示**: `日足 3年 [推奨]` / `日足 5年` / `日足 1年` / `1時間足 半年 (JST)` / `1時間足 1ヶ月 (JST)`

## アーキテクチャ
```mermaid
flowchart LR
    User["ユーザー (Browser)"] -->|"HTTPS"| FE["Frontend\nNext.js App Router + Tailwind CSS\nTradingView Lightweight Charts v5\n(Vercel)"]
    FE -->|"POST /api/analyze\nPOST /api/analyze/batch"| BE["Backend\nFastAPI + HUE (tshue)\nDocker / Python 3.11\n(Google Cloud Run / asia-northeast1)"]
    BE -->|"OHLCV 取得"| YF["Yahoo Finance\n(yfinance)"]
```

## ローカル起動手順

### バックエンド (`/backend`)
```bash
cd backend
python -m venv .venv
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

テスト:
```bash
cd backend
pytest -v
```

### フロントエンド (`/frontend`)
```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

## 免責事項
本アプリケーションは統計的な時系列セグメンテーションによる可視化・分析支援を目的としており、特定の暗号資産の売買を推奨するものではありません。投資判断はご自身の責任で行ってください。
