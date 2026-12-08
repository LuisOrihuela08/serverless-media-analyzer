from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from boto3.dynamodb.conditions import Attr, Key

from helpers import BUCKET, MEDIA_ID, USER_ID, api_event, body_of, client_error, load_handler


@pytest.fixture
def ctx(monkeypatch):
    module = load_handler("get_results")
    table, s3 = MagicMock(), MagicMock()
    s3.generate_presigned_url.side_effect = lambda op, Params, ExpiresIn, HttpMethod: f"https://signed/{Params['Key']}"
    monkeypatch.setattr(module, "_table", lambda: table)
    monkeypatch.setattr(module, "_s3", lambda: s3)
    return SimpleNamespace(module=module, table=table, s3=s3)


ITEMS = [
    {
        "userId": USER_ID,
        "mediaId": MEDIA_ID,
        "mediaType": "IMAGE",
        "status": "COMPLETED",
        "moderationStatus": "APPROVED",
        "s3Key": f"uploads/{USER_ID}/{MEDIA_ID}/cat.jpg",
        "labels": [{"name": "Cat", "confidence": Decimal("98.12")}],
        "createdAt": "2026-12-01T10:00:00+00:00",
    },
    {
        "userId": USER_ID,
        "mediaId": "m-2",
        "mediaType": "AUDIO",
        "status": "PROCESSING",
        "s3Key": f"uploads/{USER_ID}/m-2/note.mp3",
        "createdAt": "2026-12-02T10:00:00+00:00",
    },
]


def test_returns_only_authenticated_user_items_with_preview_urls(ctx):
    ctx.table.query.return_value = {"Items": [dict(i) for i in ITEMS]}

    response = ctx.module.lambda_handler(api_event(), None)

    assert response["statusCode"] == 200
    query_kwargs = ctx.table.query.call_args.kwargs
    assert query_kwargs["KeyConditionExpression"] == Key("userId").eq(USER_ID)
    assert "FilterExpression" not in query_kwargs

    body = body_of(response)
    assert body["count"] == 2
    # newest first
    assert [i["mediaId"] for i in body["items"]] == ["m-2", MEDIA_ID]
    completed = body["items"][1]
    assert completed["previewUrl"] == f"https://signed/{ITEMS[0]['s3Key']}"
    assert completed["labels"][0]["confidence"] == 98.12  # Decimal serialized
    assert "previewUrl" not in body["items"][0]  # still PROCESSING

    presign = ctx.s3.generate_presigned_url.call_args
    assert presign.args[0] == "get_object"
    assert presign.kwargs["ExpiresIn"] == 900
    assert presign.kwargs["Params"]["Bucket"] == BUCKET


def test_filters_are_applied_as_filter_expression(ctx):
    ctx.table.query.return_value = {"Items": []}
    response = ctx.module.lambda_handler(
        api_event(query={"mediaType": "audio", "urgency": "High", "moderationStatus": "FLAGGED"}), None
    )
    assert response["statusCode"] == 200
    expected = Attr("mediaType").eq("AUDIO") & Attr("urgency").eq("HIGH") & Attr("moderationStatus").eq("FLAGGED")
    assert ctx.table.query.call_args.kwargs["FilterExpression"] == expected


def test_unknown_query_params_are_ignored(ctx):
    ctx.table.query.return_value = {"Items": []}
    response = ctx.module.lambda_handler(api_event(query={"foo": "bar", "urgency": ""}), None)
    assert response["statusCode"] == 200
    assert "FilterExpression" not in ctx.table.query.call_args.kwargs


@pytest.mark.parametrize("query", [{"urgency": "CRITICAL"}, {"mediaType": "VIDEO"}, {"moderationStatus": "OK"}])
def test_invalid_filter_returns_400(ctx, query):
    response = ctx.module.lambda_handler(api_event(query=query), None)
    assert response["statusCode"] == 400
    ctx.table.query.assert_not_called()


def test_paginates_through_all_items(ctx):
    ctx.table.query.side_effect = [
        {"Items": [dict(ITEMS[0])], "LastEvaluatedKey": {"userId": USER_ID, "mediaId": MEDIA_ID}},
        {"Items": [dict(ITEMS[1])]},
    ]
    body = body_of(ctx.module.lambda_handler(api_event(), None))
    assert body["count"] == 2
    second_call = ctx.table.query.call_args_list[1].kwargs
    assert second_call["ExclusiveStartKey"] == {"userId": USER_ID, "mediaId": MEDIA_ID}


def test_missing_jwt_returns_401(ctx):
    response = ctx.module.lambda_handler(api_event(user_id=None), None)
    assert response["statusCode"] == 401
    ctx.table.query.assert_not_called()


def test_dynamodb_error_returns_500(ctx):
    ctx.table.query.side_effect = client_error("InternalServerError", "Query")
    assert ctx.module.lambda_handler(api_event(), None)["statusCode"] == 500
