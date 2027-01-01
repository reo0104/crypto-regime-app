import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_health(client: TestClient):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_analyze_btc_bare_symbol_daily_3y_with_24h_stats(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "BTC",
            "period": "3y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["ticker"] == "BTC-USD"
    assert data["quote_currency"] == "USD"
    assert len(data["candles"]) >= 300
    assert len(data["segments"]) >= 2
    assert len(data["summaries"]) >= 2
    assert data["latest_price"] is not None and data["latest_price"] > 0
    assert data["ma_24h"] is not None and data["ma_24h"] > 0
    assert data["deviation_24h_pct"] is not None
    assert data["usdjpy_rate"] is not None and data["usdjpy_rate"] > 50
    assert data["latest_price_jpy"] is not None and data["latest_price_jpy"] > 0
    assert isinstance(data["latest_bar_unconfirmed"], bool)
    assert data["dominant_state_ratio_pct"] is not None
    assert sum(seg["bars"] for seg in data["segments"]) == len(data["candles"])


def test_analyze_sui_alias_resolution(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "SUI",
            "period": "1y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["ticker"] == "SUI-USD"
    assert len(data["candles"]) >= 200
    assert len(data["summaries"]) >= 2


def test_analyze_hourly_1mo_keeps_full_bars(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "BTC",
            "period": "1mo",
            "interval": "1h",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    # Volume==0 除外を撤廃したため、1ヶ月1時間足は 600本以上（約700本）保持されること
    assert len(data["candles"]) >= 600
    assert data["ma_24h"] is not None


def test_analyze_4h_resample_6mo(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "BTC",
            "period": "6mo",
            "interval": "4h",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["interval"] == "4h"
    assert len(data["candles"]) >= 900
    assert len(data["summaries"]) >= 2


def test_analyze_invalid_crypto_returns_400(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "INVALIDCOIN9999",
            "period": "3y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 400


def test_analyze_hourly_invalid_period_returns_422(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "BTC",
            "period": "3y",
            "interval": "1h",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 422


def test_analyze_batch_with_sui_and_partial_failure(client: TestClient):
    res = client.post(
        "/api/analyze/batch",
        json={
            "tickers": ["BTC", "ETH", "SOL", "SUI", "ADA", "XLM", "INVALIDCOIN9999"],
            "period": "1y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    payload = res.json()
    assert payload["usdjpy_rate"] is not None
    results = payload["results"]
    assert [r["ticker"] for r in results] == [
        "BTC-USD",
        "ETH-USD",
        "SOL-USD",
        "SUI-USD",
        "ADA-USD",
        "XLM-USD",
        "INVALIDCOIN9999-USD",
    ]
    for ok_item in results[:6]:
        assert ok_item["status"] == "ok"
        assert ok_item["quote_currency"] == "USD"
        assert ok_item["latest_price"] is not None
        assert ok_item["latest_price_jpy"] is not None
        assert ok_item["ma_24h"] is not None
        assert ok_item["dominant_state_ratio_pct"] is not None
        if ok_item["dominant_state_ratio_pct"] >= 75.0:
            assert any("信頼度" in w for w in ok_item["warnings"])
    assert results[6]["status"] == "error"


def test_analyze_batch_over_limit_returns_422(client: TestClient):
    res = client.post(
        "/api/analyze/batch",
        json={
            "tickers": [f"COIN{i}" for i in range(11)],
            "period": "3y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 422
