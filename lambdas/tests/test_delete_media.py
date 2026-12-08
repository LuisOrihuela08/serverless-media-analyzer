from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from helpers import BUCKET, MEDIA_ID, USER_ID, api_event, body_of, client_error, load_handler


@pytest.fixture
def ctx(monkeypatch):
    module = load_handler("delete_media")
    table, s3 = MagicMock(), MagicMock()
    s3.delete_objects.return_value = {}
    monkeypatch.setattr(module, "_table", lambda: table)
    monkeypatch.setattr(module, "_s3", lambda: s3)
    return SimpleNamespace(module=module, table=table, s3=s3)


def _event(media_id=MEDIA_ID, user_id=USER_ID):
    return api_event(user_id=user_id, path_params={"mediaId": media_id} if media_id is not None else None)


def _item(media_type="IMAGE", file_name="cat.jpg"):
    return {
        "userId": USER_ID,
        "mediaId": MEDIA_ID,
        "mediaType": media_type,
        "s3Key": f"uploads/{USER_ID}/{MEDIA_ID}/{file_name}",
    }


def test_delete_image_removes_object_and_record(ctx):
    ctx.table.get_item.return_value = {"Item": _item()}

    response = ctx.module.lambda_handler(_event(), None)

    assert response["statusCode"] == 200
    assert body_of(response) == {"mediaId": MEDIA_ID, "deleted": True}
    key = {"userId": USER_ID, "mediaId": MEDIA_ID}
    ctx.table.get_item.assert_called_once_with(Key=key)
    ctx.s3.delete_objects.assert_called_once_with(
        Bucket=BUCKET, Delete={"Objects": [{"Key": _item()["s3Key"]}], "Quiet": True}
    )
    ctx.table.delete_item.assert_called_once_with(Key=key, ConditionExpression="attribute_exists(userId)")


def test_delete_audio_also_removes_transcript(ctx):
    ctx.table.get_item.return_value = {"Item": _item("AUDIO", "note.mp3")}

    ctx.module.lambda_handler(_event(), None)

    objects = ctx.s3.delete_objects.call_args.kwargs["Delete"]["Objects"]
    assert {"Key": f"transcripts/{USER_ID}_{MEDIA_ID}.json"} in objects
    assert len(objects) == 2


def test_media_of_another_user_returns_404(ctx):
    # The lookup uses the caller's userId as PK, so another user's item is never found.
    ctx.table.get_item.return_value = {}
    response = ctx.module.lambda_handler(_event(user_id="someone-else"), None)

    assert response["statusCode"] == 404
    assert ctx.table.get_item.call_args.kwargs["Key"]["userId"] == "someone-else"
    ctx.s3.delete_objects.assert_not_called()
    ctx.table.delete_item.assert_not_called()


def test_missing_jwt_returns_401(ctx):
    assert ctx.module.lambda_handler(_event(user_id=None), None)["statusCode"] == 401
    ctx.table.get_item.assert_not_called()


@pytest.mark.parametrize("media_id", [None, "", "not-a-uuid", "../../etc"])
def test_invalid_media_id_returns_400(ctx, media_id):
    assert ctx.module.lambda_handler(_event(media_id=media_id), None)["statusCode"] == 400
    ctx.table.get_item.assert_not_called()


def test_s3_errors_keep_record_and_return_500(ctx):
    ctx.table.get_item.return_value = {"Item": _item()}
    ctx.s3.delete_objects.return_value = {"Errors": [{"Key": "x", "Code": "AccessDenied"}]}

    assert ctx.module.lambda_handler(_event(), None)["statusCode"] == 500
    ctx.table.delete_item.assert_not_called()


def test_concurrent_delete_returns_404(ctx):
    ctx.table.get_item.return_value = {"Item": _item()}
    ctx.table.delete_item.side_effect = client_error("ConditionalCheckFailedException", "DeleteItem")
    assert ctx.module.lambda_handler(_event(), None)["statusCode"] == 404


def test_dynamodb_error_returns_500(ctx):
    ctx.table.get_item.side_effect = client_error("InternalServerError", "GetItem")
    assert ctx.module.lambda_handler(_event(), None)["statusCode"] == 500
