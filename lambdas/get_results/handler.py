"""
get_results - API Gateway HTTP API (GET /media)

Returns the media items of the authenticated user only (PK = JWT `sub`),
optionally filtered by query params `mediaType`, `moderationStatus` and `urgency`,
and adds a pre-signed GET `previewUrl` (15 min) for each S3 object.
"""

import json
import logging
import os
from decimal import Decimal
from functools import lru_cache

import boto3
from boto3.dynamodb.conditions import Attr, Key
from botocore.config import Config
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

PREVIEW_URL_EXPIRES_SECONDS = 900  # 15 minutes

ALLOWED_FILTERS = {
    "mediaType": {"IMAGE", "AUDIO"},
    "moderationStatus": {"APPROVED", "FLAGGED"},
    "urgency": {"HIGH", "MEDIUM", "LOW"},
    "status": {"PROCESSING", "COMPLETED", "FAILED"},
}


class ValidationError(Exception):
    """Raised when the client request is invalid (HTTP 400)."""


@lru_cache(maxsize=None)
def _table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@lru_cache(maxsize=None)
def _s3():
    return boto3.client(
        "s3",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def _log(level, message, **fields):
    logger.log(level, json.dumps({"message": message, **fields}, default=str))


def _json_default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, set):
        return sorted(value)
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def _response(status_code, body):
    return {
        "statusCode": status_code,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body, default=_json_default),
    }


def _get_user_id(event):
    try:
        user_id = event["requestContext"]["authorizer"]["jwt"]["claims"]["sub"]
    except (KeyError, TypeError):
        return None
    return user_id or None


def parse_filters(query_params):
    filters = {}
    for name, value in (query_params or {}).items():
        if name not in ALLOWED_FILTERS or value in (None, ""):
            continue
        normalized = value.strip().upper()
        if normalized not in ALLOWED_FILTERS[name]:
            allowed = ", ".join(sorted(ALLOWED_FILTERS[name]))
            raise ValidationError(f"Invalid value '{value}' for '{name}'. Allowed: {allowed}")
        filters[name] = normalized
    return filters


def query_user_items(user_id, filters):
    kwargs = {"KeyConditionExpression": Key("userId").eq(user_id)}
    filter_expression = None
    for name, value in filters.items():
        condition = Attr(name).eq(value)
        filter_expression = condition if filter_expression is None else filter_expression & condition
    if filter_expression is not None:
        kwargs["FilterExpression"] = filter_expression

    items = []
    while True:
        page = _table().query(**kwargs)
        items.extend(page.get("Items", []))
        last_key = page.get("LastEvaluatedKey")
        if not last_key:
            return items
        kwargs["ExclusiveStartKey"] = last_key


def build_preview_url(s3_key):
    return _s3().generate_presigned_url(
        "get_object",
        Params={"Bucket": os.environ["BUCKET_NAME"], "Key": s3_key},
        ExpiresIn=PREVIEW_URL_EXPIRES_SECONDS,
        HttpMethod="GET",
    )


def lambda_handler(event, context):
    user_id = _get_user_id(event)
    if not user_id:
        return _response(401, {"message": "Unauthorized"})

    try:
        filters = parse_filters(event.get("queryStringParameters"))
    except ValidationError as exc:
        return _response(400, {"message": str(exc)})

    try:
        items = query_user_items(user_id, filters)
        for item in items:
            # Only expose a preview once the object has been processed/uploaded.
            if item.get("s3Key") and item.get("status") != "PROCESSING":
                item["previewUrl"] = build_preview_url(item["s3Key"])
    except ClientError as exc:
        _log(logging.ERROR, "Failed to fetch media", userId=user_id, error=str(exc))
        return _response(500, {"message": "Could not fetch media"})

    items.sort(key=lambda i: i.get("createdAt", ""), reverse=True)
    _log(logging.INFO, "Media fetched", userId=user_id, count=len(items), filters=filters)
    return _response(200, {"items": items, "count": len(items)})
