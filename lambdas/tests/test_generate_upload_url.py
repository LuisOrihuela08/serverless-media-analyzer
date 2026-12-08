from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from helpers import BUCKET, USER_ID, api_event, body_of, client_error, load_handler


@pytest.fixture
def ctx(monkeypatch):
    module = load_handler("generate_upload_url")
    table, s3 = MagicMock(), MagicMock()
    s3.generate_presigned_url.return_value = "https://signed-put-url"
    monkeypatch.setattr(module, "_table", lambda: table)
    monkeypatch.setattr(module, "_s3", lambda: s3)
    return SimpleNamespace(module=module, table=table, s3=s3)


def _body(file_name="cat.jpg", content_type="image/jpeg", media_type="IMAGE"):
    return {"fileName": file_name, "contentType": content_type, "mediaType": media_type}


def test_image_upload_creates_processing_item_and_presigned_put(ctx):
    response = ctx.module.lambda_handler(api_event(body=_body()), None)

    assert response["statusCode"] == 201
    body = body_of(response)
    media_id = body["mediaId"]
    assert body["uploadUrl"] == "https://signed-put-url"
    assert body["s3Key"] == f"uploads/{USER_ID}/{media_id}/cat.jpg"

    item = ctx.table.put_item.call_args.kwargs["Item"]
    assert item["userId"] == USER_ID
    assert item["mediaId"] == media_id
    assert item["status"] == "PROCESSING"
    assert item["mediaType"] == "IMAGE"
    assert item["s3Key"] == body["s3Key"]
    assert ctx.table.put_item.call_args.kwargs["ConditionExpression"] == "attribute_not_exists(mediaId)"

    presign = ctx.s3.generate_presigned_url.call_args
    assert presign.args[0] == "put_object"
    assert presign.kwargs["Params"] == {"Bucket": BUCKET, "Key": body["s3Key"], "ContentType": "image/jpeg"}
    assert presign.kwargs["HttpMethod"] == "PUT"


@pytest.mark.parametrize(
    "file_name,content_type,media_type",
    [
        ("photo.jpeg", "image/jpeg", "IMAGE"),
        ("logo.PNG", "image/png", "image"),
        ("note.mp3", "audio/mpeg", "AUDIO"),
        ("call.wav", "audio/wav", "AUDIO"),
    ],
)
def test_allowed_extensions(ctx, file_name, content_type, media_type):
    response = ctx.module.lambda_handler(api_event(body=_body(file_name, content_type, media_type)), None)
    assert response["statusCode"] == 201


def test_base64_encoded_body_is_supported(ctx):
    response = ctx.module.lambda_handler(api_event(body=_body(), base64_body=True), None)
    assert response["statusCode"] == 201


def test_missing_jwt_claims_returns_401(ctx):
    response = ctx.module.lambda_handler(api_event(user_id=None, body=_body()), None)
    assert response["statusCode"] == 401
    ctx.table.put_item.assert_not_called()


@pytest.mark.parametrize(
    "body",
    [
        None,
        "not-json",
        "[]",
        {"fileName": "cat.jpg", "contentType": "image/jpeg"},  # missing mediaType
        _body("anim.gif", "image/gif", "IMAGE"),  # unsupported extension
        _body("noextension", "image/jpeg", "IMAGE"),
        _body("cat.jpg", "image/jpeg", "AUDIO"),  # mediaType mismatch
        _body("cat.jpg", "image/png", "IMAGE"),  # contentType mismatch
        _body("song.mp3", "video/mp4", "AUDIO"),
    ],
)
def test_invalid_requests_return_400(ctx, body):
    response = ctx.module.lambda_handler(api_event(body=body), None)
    assert response["statusCode"] == 400
    ctx.table.put_item.assert_not_called()
    ctx.s3.generate_presigned_url.assert_not_called()


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("../../etc/evil name.JPG", "evil_name.jpg"),
        ("C:\\Users\\me\\Mi Foto (1).png", "Mi_Foto__1.png"),
        ("canción ñandú.mp3", "canci_n__and.mp3"),
        ("...png", "file.png"),
    ],
)
def test_sanitize_file_name(ctx, raw, expected):
    assert ctx.module.sanitize_file_name(raw) == expected


def test_sanitize_file_name_limits_length(ctx):
    result = ctx.module.sanitize_file_name("a" * 500 + ".wav")
    assert len(result) <= ctx.module.MAX_FILENAME_LENGTH
    assert result.endswith(".wav")


def test_dynamodb_error_returns_500(ctx):
    ctx.table.put_item.side_effect = client_error("ProvisionedThroughputExceededException", "PutItem")
    response = ctx.module.lambda_handler(api_event(body=_body()), None)
    assert response["statusCode"] == 500
    ctx.s3.generate_presigned_url.assert_not_called()
