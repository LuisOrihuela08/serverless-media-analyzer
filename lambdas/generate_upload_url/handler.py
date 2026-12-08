"""
generate_upload_url - API Gateway HTTP API (POST /upload-url)

Flow:
1. Extract the authenticated userId from the Cognito JWT claims (`sub`).
2. Validate the request body: { fileName, contentType, mediaType }.
3. Create the initial DynamoDB item with status=PROCESSING.
4. Return a pre-signed S3 PUT URL so the browser uploads directly to S3.
"""

import base64
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

UPLOAD_PREFIX = "uploads"
MAX_FILENAME_LENGTH = 128

# extension -> (mediaType, allowed contentTypes)
ALLOWED_EXTENSIONS = {
    ".jpg": ("IMAGE", {"image/jpeg"}),
    ".jpeg": ("IMAGE", {"image/jpeg"}),
    ".png": ("IMAGE", {"image/png"}),
    ".mp3": ("AUDIO", {"audio/mpeg", "audio/mp3"}),
    ".wav": ("AUDIO", {"audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"}),
}


class ValidationError(Exception):
    """Raised when the client request is invalid (HTTP 400)."""


# --------------------------------------------------------------------------- #
# AWS clients (lazy, cached per container)
# --------------------------------------------------------------------------- #
@lru_cache(maxsize=None)
def _table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@lru_cache(maxsize=None)
def _s3():
    # SigV4 + virtual-hosted style avoids redirects (and CORS failures) on new buckets.
    return boto3.client(
        "s3",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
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


def _parse_body(event):
    raw = event.get("body")
    if not raw:
        raise ValidationError("Request body is required")
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    try:
        body = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValidationError("Request body must be valid JSON") from exc
    if not isinstance(body, dict):
        raise ValidationError("Request body must be a JSON object")
    return body


def sanitize_file_name(file_name):
    """Keep only the base name and replace unsafe characters for S3 keys."""
    base = re.split(r"[\\/]", file_name.strip())[-1]
    stem, dot, ext = base.rpartition(".")
    if not dot:
        stem, ext = base, ""
    stem = re.sub(r"[^A-Za-z0-9._-]", "_", stem).strip("._") or "file"
    ext = ext.lower()
    max_stem = MAX_FILENAME_LENGTH - (len(ext) + 1 if ext else 0)
    return f"{stem[:max_stem]}.{ext}" if ext else stem[:MAX_FILENAME_LENGTH]


def validate_request(body):
    """Validate payload and return (safe_file_name, content_type, media_type)."""
    file_name = body.get("fileName")
    content_type = body.get("contentType")
    media_type = body.get("mediaType")

    for field, value in (("fileName", file_name), ("contentType", content_type), ("mediaType", media_type)):
        if not isinstance(value, str) or not value.strip():
            raise ValidationError(f"'{field}' is required and must be a non-empty string")

    content_type = content_type.strip().lower()
    media_type = media_type.strip().upper()
    safe_name = sanitize_file_name(file_name)
    ext = os.path.splitext(safe_name)[1].lower()

    if ext not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ValidationError(f"Unsupported file extension '{ext or '(none)'}'. Allowed: {allowed}")

    expected_media_type, allowed_content_types = ALLOWED_EXTENSIONS[ext]
    if media_type != expected_media_type:
        raise ValidationError(f"mediaType '{media_type}' does not match extension '{ext}' (expected {expected_media_type})")
    if content_type not in allowed_content_types:
        raise ValidationError(f"contentType '{content_type}' is not valid for extension '{ext}'")

    return safe_name, content_type, media_type


# --------------------------------------------------------------------------- #
# Handler
# --------------------------------------------------------------------------- #
def lambda_handler(event, context):
    user_id = _get_user_id(event)
    if not user_id:
        return _response(401, {"message": "Unauthorized"})

    try:
        safe_name, content_type, media_type = validate_request(_parse_body(event))
    except ValidationError as exc:
        return _response(400, {"message": str(exc)})

    media_id = str(uuid.uuid4())
    s3_key = f"{UPLOAD_PREFIX}/{user_id}/{media_id}/{safe_name}"
    now = datetime.now(timezone.utc).isoformat()
    expires_in = int(os.environ.get("UPLOAD_URL_EXPIRES_SECONDS", "300"))

    try:
        _table().put_item(
            Item={
                "userId": user_id,
                "mediaId": media_id,
                "mediaType": media_type,
                "fileName": safe_name,
                "contentType": content_type,
                "s3Key": s3_key,
                "status": "PROCESSING",
                "createdAt": now,
                "updatedAt": now,
            },
            ConditionExpression="attribute_not_exists(mediaId)",
        )
        upload_url = _s3().generate_presigned_url(
            "put_object",
            Params={
                "Bucket": os.environ["BUCKET_NAME"],
                "Key": s3_key,
                "ContentType": content_type,
            },
            ExpiresIn=expires_in,
            HttpMethod="PUT",
        )
    except ClientError as exc:
        _log(logging.ERROR, "Failed to create upload URL", userId=user_id, mediaId=media_id, error=str(exc))
        return _response(500, {"message": "Could not create upload URL"})

    _log(logging.INFO, "Upload URL created", userId=user_id, mediaId=media_id, mediaType=media_type, s3Key=s3_key)
    return _response(
        201,
        {
            "mediaId": media_id,
            "uploadUrl": upload_url,
            "s3Key": s3_key,
            "contentType": content_type,
            "expiresIn": expires_in,
        },
    )
