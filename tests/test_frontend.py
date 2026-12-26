import pytest


@pytest.mark.parametrize("url, mime", [
    ("/", "text/html"),
    ("/js/app.js", "javascript"),
    ("/css/base.css", "text/css"),
])
def test_frontend_routes(client, url, mime):
    response = client.get(url)
    assert response.status_code == 200
    assert mime in response.headers["content-type"]
    assert response.content


def test_missing_asset_and_unknown_api(client):
    assert client.get("/js/missing.js").status_code == 404
    assert client.get("/api/missing").status_code == 404
