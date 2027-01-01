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


def test_analyze_btc_bare_symbol_daily_3y(client: TestClient):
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
    assert len(data["candles"]) >= 300
    assert len(data["segments"]) >= 2
    assert len(data["summaries"]) >= 2
    assert data["current_state"] == data["candles"][-1]["state"]
    assert sum(seg["bars"] for seg in data["segments"]) == len(data["candles"])


def test_analyze_eth_usdt_pair_trend(client: TestClient):
    res = client.post(
        "/api/analyze",
        json={
            "ticker": "ETH/USDT",
            "period": "3y",
            "interval": "1d",
            "feature_set": "trend",
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["ticker"] == "ETH-USD"
    assert data["feature_set"] == "trend"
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
    body = res.json()
    assert "detail" in body
    assert len(body["detail"]) > 0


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


def test_analyze_batch_crypto_dedup_and_partial_failure(client: TestClient):
    res = client.post(
        "/api/analyze/batch",
        json={
            "tickers": ["BTC", "ETH", "SOL", "BTC-USD", "INVALIDCOIN9999"],
            "period": "3y",
            "interval": "1d",
            "feature_set": "standard",
        },
    )
    assert res.status_code == 200, res.text
    results = res.json()["results"]
    assert [r["ticker"] for r in results] == [
        "BTC-USD",
        "ETH-USD",
        "SOL-USD",
        "INVALIDCOIN9999-USD",
    ]
    for ok_item in results[:3]:
        assert ok_item["status"] == "ok"
        assert ok_item["total_bars"] >= 300
        assert ok_item["current_segment_bars"] >= 1
    assert results[3]["status"] == "error"
    assert results[3]["error"]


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
