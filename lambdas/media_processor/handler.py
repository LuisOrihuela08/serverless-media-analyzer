"""
media_processor - Asynchronous processor (S3 Event Notifications + EventBridge)

Triggers:
* S3 ObjectCreated on prefix `uploads/` (key: uploads/{userId}/{mediaId}/{fileName})
    - IMAGE (.jpg/.jpeg/.png): Rekognition labels + moderation + text -> COMPLETED
    - AUDIO (.mp3/.wav): start Transcribe job `{userId}_{mediaId}` with output
      `transcripts/{userId}_{mediaId}.json` (outside `uploads/` -> no recursion)
* EventBridge "Transcribe Job State Change" (COMPLETED | FAILED)
    - COMPLETED: read transcript, Comprehend sentiment + key phrases, urgency -> COMPLETED
    - FAILED: mark the item as FAILED with the job FailureReason

Any processing error is logged as structured JSON and the item is set to FAILED.
"""

import json
import logging
import os
import re
from datetime import datetime, timezone
from decimal import Decimal
from functools import lru_cache
from urllib.parse import unquote_plus

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

UPLOAD_PREFIX = "uploads"
TRANSCRIPTS_PREFIX = "transcripts"

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png"}
AUDIO_FORMATS = {".mp3": "mp3", ".wav": "wav"}

# Rekognition thresholds (PROJECT_CONTEXT 5.1)
MODERATION_MIN_CONFIDENCE = 70
LABELS_MAX = 10
LABELS_MIN_CONFIDENCE = 75
TEXT_MIN_CONFIDENCE = 80

# Comprehend (PROJECT_CONTEXT 5.2)
COMPREHEND_MAX_BYTES = 4900
HIGH_URGENCY_NEGATIVE_SCORE = 0.75

MAX_ERROR_MESSAGE_LENGTH = 1000
JOB_NAME_PATTERN = re.compile(r"^[0-9a-zA-Z._-]{1,200}$")


# --------------------------------------------------------------------------- #
# AWS clients (lazy, cached per container)
# --------------------------------------------------------------------------- #
@lru_cache(maxsize=None)
def _table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


@lru_cache(maxsize=None)
def _s3():
    return boto3.client("s3")


@lru_cache(maxsize=None)
def _rekognition():
    return boto3.client("rekognition")


@lru_cache(maxsize=None)
def _transcribe():
    return boto3.client("transcribe")


@lru_cache(maxsize=None)
def _comprehend():
    return boto3.client("comprehend")


# --------------------------------------------------------------------------- #
# Generic helpers
# --------------------------------------------------------------------------- #
def _log(level, message, **fields):
    logger.log(level, json.dumps({"message": message, **fields}, default=str))


def _now():
    return datetime.now(timezone.utc).isoformat()


def to_decimal(value, ndigits=4):
    """DynamoDB (boto3) rejects floats -> store numbers as Decimal."""
    return Decimal(str(round(float(value), ndigits)))


def _error_code(exc):
    return exc.response.get("Error", {}).get("Code") if isinstance(exc, ClientError) else None


class ItemNotFound(Exception):
    """The DynamoDB item does not exist (e.g. it was deleted by the user)."""


def update_item(user_id, media_id, attributes):
    """SET the given attributes on an existing item (never creates a new one)."""
    attributes = {**attributes, "updatedAt": _now()}
    names, values, sets = {}, {}, []
    for i, (key, value) in enumerate(attributes.items()):
        names[f"#a{i}"] = key
        values[f":v{i}"] = value
        sets.append(f"#a{i} = :v{i}")
    try:
        _table().update_item(
            Key={"userId": user_id, "mediaId": media_id},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression="attribute_exists(userId)",
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
        )
    except ClientError as exc:
        if _error_code(exc) == "ConditionalCheckFailedException":
            raise ItemNotFound(f"{user_id}/{media_id}") from exc
        raise


def mark_failed(user_id, media_id, error_message):
    _log(logging.ERROR, "Media processing failed", userId=user_id, mediaId=media_id, error=error_message)
    try:
        update_item(
            user_id,
            media_id,
            {"status": "FAILED", "errorMessage": str(error_message)[:MAX_ERROR_MESSAGE_LENGTH]},
        )
    except ItemNotFound:
        _log(logging.WARNING, "Item not found while marking FAILED", userId=user_id, mediaId=media_id)


# --------------------------------------------------------------------------- #
# Key / job-name parsing
# --------------------------------------------------------------------------- #
def parse_upload_key(key):
    """uploads/{userId}/{mediaId}/{fileName} -> (userId, mediaId, fileName) or None."""
    parts = key.split("/", 3)
    if len(parts) != 4 or parts[0] != UPLOAD_PREFIX or not all(parts[1:]):
        return None
    return parts[1], parts[2], parts[3]


def build_job_name(user_id, media_id):
    return f"{user_id}_{media_id}"


def parse_job_name(job_name):
    """`{userId}_{mediaId}` -> (userId, mediaId). Both are UUIDs (no underscores)."""
    user_id, sep, media_id = (job_name or "").rpartition("_")
    if not sep or not user_id or not media_id:
        return None
    return user_id, media_id


def transcript_key(user_id, media_id):
    return f"{TRANSCRIPTS_PREFIX}/{build_job_name(user_id, media_id)}.json"


# --------------------------------------------------------------------------- #
# Business rules (pure functions -> easy to unit test)
# --------------------------------------------------------------------------- #
def evaluate_moderation(moderation_labels):
    """PROJECT_CONTEXT 5.1: [] -> APPROVED, otherwise FLAGGED."""
    if not moderation_labels:
        return "APPROVED", [], []
    reasons, details = [], []
    for lbl in moderation_labels:
        name = lbl.get("Name", "Unknown")
        if name not in reasons:
            reasons.append(name)
        details.append(
            {
                "name": name,
                "parentName": lbl.get("ParentName", ""),
                "confidence": to_decimal(lbl.get("Confidence", 0), 2),
            }
        )
    return "FLAGGED", reasons, details


def extract_detected_text(text_detections):
    """Keep only LINE detections with Confidence >= 80."""
    return [
        {"text": det["DetectedText"], "confidence": to_decimal(det["Confidence"], 2)}
        for det in text_detections
        if det.get("Type") == "LINE" and det.get("Confidence", 0) >= TEXT_MIN_CONFIDENCE and det.get("DetectedText")
    ]


def truncate_utf8(text, max_bytes=COMPREHEND_MAX_BYTES):
    """Truncate to at most `max_bytes` UTF-8 bytes without splitting multibyte chars."""
    encoded = text.encode("utf-8")
    if len(encoded) <= max_bytes:
        return text
    return encoded[:max_bytes].decode("utf-8", errors="ignore")


def classify_urgency(sentiment, sentiment_scores):
    """PROJECT_CONTEXT 5.2 urgency rules."""
    negative = float(sentiment_scores.get("Negative", 0))
    if sentiment == "NEGATIVE":
        return "HIGH" if negative >= HIGH_URGENCY_NEGATIVE_SCORE else "MEDIUM"
    if sentiment == "MIXED":
        return "MEDIUM"
    return "LOW"


def moderation_for_urgency(urgency):
    return "FLAGGED" if urgency == "HIGH" else "APPROVED"


# --------------------------------------------------------------------------- #
# Image processing (Rekognition)
# --------------------------------------------------------------------------- #
def process_image(bucket, key, user_id, media_id):
    image = {"S3Object": {"Bucket": bucket, "Name": key}}
    rekognition = _rekognition()

    moderation = rekognition.detect_moderation_labels(Image=image, MinConfidence=MODERATION_MIN_CONFIDENCE)
    labels = rekognition.detect_labels(Image=image, MaxLabels=LABELS_MAX, MinConfidence=LABELS_MIN_CONFIDENCE)
    text = rekognition.detect_text(Image=image)

    moderation_status, reasons, moderation_details = evaluate_moderation(moderation.get("ModerationLabels", []))
    attributes = {
        "status": "COMPLETED",
        "moderationStatus": moderation_status,
        "moderationReasons": reasons,
        "moderationLabels": moderation_details,
        "labels": [
            {"name": lbl["Name"], "confidence": to_decimal(lbl["Confidence"], 2)}
            for lbl in labels.get("Labels", [])
        ],
        "detectedText": extract_detected_text(text.get("TextDetections", [])),
    }
    update_item(user_id, media_id, attributes)
    _log(
        logging.INFO,
        "Image processed",
        userId=user_id,
        mediaId=media_id,
        moderationStatus=moderation_status,
        moderationReasons=reasons,
    )


# --------------------------------------------------------------------------- #
# Audio processing (Transcribe -> Comprehend)
# --------------------------------------------------------------------------- #
def start_transcription(bucket, key, user_id, media_id, media_format):
    job_name = build_job_name(user_id, media_id)
    if not JOB_NAME_PATTERN.match(job_name):
        raise ValueError(f"Invalid Transcribe job name derived from key: {job_name}")

    try:
        _transcribe().start_transcription_job(
            TranscriptionJobName=job_name,
            LanguageCode=os.environ.get("TRANSCRIBE_LANGUAGE_CODE", "es-ES"),
            MediaFormat=media_format,
            Media={"MediaFileUri": f"s3://{bucket}/{key}"},
            OutputBucketName=bucket,
            OutputKey=transcript_key(user_id, media_id),
        )
    except ClientError as exc:
        # S3 may deliver the same event more than once -> job already exists.
        if _error_code(exc) == "ConflictException":
            _log(logging.WARNING, "Transcription job already exists", jobName=job_name)
            return
        raise

    update_item(user_id, media_id, {"transcriptionJobName": job_name})
    _log(logging.INFO, "Transcription job started", userId=user_id, mediaId=media_id, jobName=job_name)


def analyze_transcript(transcript):
    """Return the audio analysis attributes for a transcript text."""
    transcript = (transcript or "").strip()
    if not transcript:
        # Silent audio: do not call Comprehend.
        return {
            "transcript": "",
            "sentiment": "NEUTRAL",
            "sentimentScores": {},
            "keyPhrases": [],
            "urgency": "LOW",
            "moderationStatus": "APPROVED",
        }

    language = os.environ.get("COMPREHEND_LANGUAGE_CODE", "es")
    text = truncate_utf8(transcript)
    comprehend = _comprehend()
    sentiment_resp = comprehend.detect_sentiment(Text=text, LanguageCode=language)
    phrases_resp = comprehend.detect_key_phrases(Text=text, LanguageCode=language)

    sentiment = sentiment_resp["Sentiment"]
    raw_scores = sentiment_resp.get("SentimentScore", {})
    urgency = classify_urgency(sentiment, raw_scores)

    key_phrases = []
    for phrase in phrases_resp.get("KeyPhrases", []):
        value = phrase.get("Text", "").strip()
        if value and value not in key_phrases:
            key_phrases.append(value)

    return {
        "transcript": transcript,
        "sentiment": sentiment,
        "sentimentScores": {k: to_decimal(v) for k, v in raw_scores.items()},
        "keyPhrases": key_phrases,
        "urgency": urgency,
        "moderationStatus": moderation_for_urgency(urgency),
    }


def read_transcript(bucket, key):
    obj = _s3().get_object(Bucket=bucket, Key=key)
    payload = json.loads(obj["Body"].read())
    transcripts = payload.get("results", {}).get("transcripts", [])
    return " ".join(t.get("transcript", "") for t in transcripts).strip()


def get_failure_reason(detail, job_name):
    reason = detail.get("FailureReason")
    if reason:
        return reason
    try:
        job = _transcribe().get_transcription_job(TranscriptionJobName=job_name)
        return job["TranscriptionJob"].get("FailureReason") or "Transcription job failed"
    except ClientError as exc:
        _log(logging.WARNING, "Could not fetch transcription failure reason", jobName=job_name, error=str(exc))
        return "Transcription job failed"


# --------------------------------------------------------------------------- #
# Event routing
# --------------------------------------------------------------------------- #
def handle_s3_record(record):
    bucket = record["s3"]["bucket"]["name"]
    key = unquote_plus(record["s3"]["object"]["key"])

    parsed = parse_upload_key(key)
    if not parsed:
        _log(logging.WARNING, "Ignoring object outside uploads/{userId}/{mediaId}/", key=key)
        return
    user_id, media_id, file_name = parsed
    ext = os.path.splitext(file_name)[1].lower()

    try:
        if ext in IMAGE_EXTENSIONS:
            process_image(bucket, key, user_id, media_id)
        elif ext in AUDIO_FORMATS:
            start_transcription(bucket, key, user_id, media_id, AUDIO_FORMATS[ext])
        else:
            mark_failed(user_id, media_id, f"Unsupported file extension '{ext}'")
    except ItemNotFound:
        _log(logging.WARNING, "DynamoDB item not found, skipping", userId=user_id, mediaId=media_id, key=key)
    except Exception as exc:  # noqa: BLE001 - any AI/service error -> FAILED
        mark_failed(user_id, media_id, f"{type(exc).__name__}: {exc}")


def handle_transcribe_event(event):
    detail = event.get("detail", {})
    job_name = detail.get("TranscriptionJobName")
    status = detail.get("TranscriptionJobStatus")

    parsed = parse_job_name(job_name)
    if not parsed:
        _log(logging.WARNING, "Ignoring Transcribe job with unexpected name", jobName=job_name)
        return
    user_id, media_id = parsed

    try:
        if status == "FAILED":
            mark_failed(user_id, media_id, f"Transcribe: {get_failure_reason(detail, job_name)}")
            return
        if status != "COMPLETED":
            _log(logging.INFO, "Ignoring Transcribe status", jobName=job_name, status=status)
            return

        transcript = read_transcript(os.environ["BUCKET_NAME"], transcript_key(user_id, media_id))
        attributes = analyze_transcript(transcript)
        update_item(user_id, media_id, {"status": "COMPLETED", **attributes})
        _log(
            logging.INFO,
            "Audio processed",
            userId=user_id,
            mediaId=media_id,
            sentiment=attributes["sentiment"],
            urgency=attributes["urgency"],
        )
    except ItemNotFound:
        _log(logging.WARNING, "DynamoDB item not found, skipping", userId=user_id, mediaId=media_id)
    except Exception as exc:  # noqa: BLE001
        mark_failed(user_id, media_id, f"{type(exc).__name__}: {exc}")


def lambda_handler(event, context):
    if "Records" in event:
        for record in event["Records"]:
            if record.get("eventSource") == "aws:s3" or "s3" in record:
                handle_s3_record(record)
        return {"processed": len(event["Records"])}

    if event.get("source") == "aws.transcribe":
        handle_transcribe_event(event)
        return {"processed": 1}

    _log(logging.WARNING, "Unsupported event received", eventKeys=list(event.keys()))
    return {"processed": 0}
