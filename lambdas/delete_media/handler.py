"""
delete_media - API Gateway HTTP API (DELETE /media/{mediaId})

Deletes the uploaded S3 object (plus the Transcribe output for audios) and the
DynamoDB record. Ownership is guaranteed because the item is looked up with
PK = JWT `sub`: another user's mediaId simply returns 404.
"""

import json
import logging
import os
import uuid
from functools import lru_cache

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

TRANSCRIPTS_PREFIX = "transcripts"


@lru_cache(maxsize=None)
def _table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@lru_cache(maxsize=None)
def _s3():
    return boto3.client("s3")


def _log(level, message, **fields):
    logger.log(level, json.dumps({"message": message, **fields}, default=str))


def _response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body),
    }


def _get_user_id(event):
    try:
        user_id = event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError):
        return None
    return user_id or None


def _is_uuid(value):
    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


def lambda_handler(event, context):
    user_id = _get_user_id(event)
    if not user_id:
        return _response(401, {"message": "Unauthorized"})

    media_id = (event.get("pathParameters") or {}).get("mediaId")
    if not media_id or not _is_uuid(media_id):
        return _response(400, {"message": "A valid 'mediaId' path parameter is required"})

    key = {"userId": user_id, "mediaId": media_id}
    bucket = os.environ["BUCKET_NAME"]

    try:
        item = _table().get_item(Key=key).get("Item")
        if not item:
            return _response(404, {"message": "Media not found"})

        objects = []
        if item.get("s3Key"):
            objects.append({"Key": item["s3Key"]})
        if item.get("mediaType") == "AUDIO":
            objects.append({"Key": f"{TRANSCRIPTS_PREFIX}/{user_id}_{media_id}.json"})

        if objects:
            result = _s3().delete_objects(Bucket=bucket, Delete={"Objects": objects, "Quiet": True})
            if result.get("Errors"):
                _log(logging.ERROR, "S3 delete errors", userId=user_id, mediaId=media_id, errors=result["Errors"])
                return _response(500, {"message": "Could not delete media files"})

        _table().delete_item(Key=key, ConditionExpression="attribute_exists(userId)")
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return _response(404, {"message": "Media not found"})
        _log(logging.ERROR, "Failed to delete media", userId=user_id, mediaId=media_id, error=str(exc))
        return _response(500, {"message": "Could not delete media"})

    _log(logging.INFO, "Media deleted", userId=user_id, mediaId=media_id)
    return _response(200, {"mediaId": media_id, "deleted": True})
