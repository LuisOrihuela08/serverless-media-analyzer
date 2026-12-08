import io
import json
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from helpers import (
    BUCKET,
    MEDIA_ID,
    USER_ID,
    client_error,
    load_handler,
    s3_event,
    transcribe_event,
    updated_attributes,
)

JOB_NAME = f"{USER_ID}_{MEDIA_ID}"
IMAGE_KEY = f"uploads/{USER_ID}/{MEDIA_ID}/cat.jpg"
AUDIO_KEY = f"uploads/{USER_ID}/{MEDIA_ID}/note.mp3"


@pytest.fixture
def ctx(monkeypatch):
    module = load_handler("media_processor")
    mocks = SimpleNamespace(
        table=MagicMock(), s3=MagicMock(), rekognition=MagicMock(), transcribe=MagicMock(), comprehend=MagicMock()
    )
    monkeypatch.setattr(module, "_table", lambda: mocks.table)
    monkeypatch.setattr(module, "_s3", lambda: mocks.s3)
    monkeypatch.setattr(module, "_rekognition", lambda: mocks.rekognition)
    monkeypatch.setattr(module, "_transcribe", lambda: mocks.transcribe)
    monkeypatch.setattr(module, "_comprehend", lambda: mocks.comprehend)

    mocks.rekognition.detect_moderation_labels.return_value = {"ModerationLabels": []}
    mocks.rekognition.detect_labels.return_value = {
        "Labels": [{"Name": "Cat", "Confidence": 98.123456}, {"Name": "Pet", "Confidence": 91.5}]
    }
    mocks.rekognition.detect_text.return_value = {
        "TextDetections": [
            {"DetectedText": "HELLO WORLD", "Type": "LINE", "Confidence": 95.4},
            {"DetectedText": "HELLO", "Type": "WORD", "Confidence": 99.0},
            {"DetectedText": "blurry", "Type": "LINE", "Confidence": 60.0},
        ]
    }
    mocks.module = module
    return mocks


def _set_transcript(ctx, text):
    payload = {"jobName": JOB_NAME, "results": {"transcripts": [{"transcript": text}]}}
    ctx.s3.get_object.return_value = {"Body": io.BytesIO(json.dumps(payload).encode("utf-8"))}


def _set_sentiment(ctx, sentiment, negative=0.0, positive=0.0, neutral=0.0, mixed=0.0):
    ctx.comprehend.detect_sentiment.return_value = {
        "Sentiment": sentiment,
        "SentimentScore": {"Positive": positive, "Negative": negative, "Neutral": neutral, "Mixed": mixed},
    }
    ctx.comprehend.detect_key_phrases.return_value = {
        "KeyPhrases": [{"Text": "mi pedido"}, {"Text": "reembolso"}, {"Text": "mi pedido"}]
    }


def _last_update(ctx):
    return updated_attributes(ctx.table.update_item.call_args)


# --------------------------------------------------------------------------- #
# Pure business rules
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize(
    "sentiment,negative,expected",
    [
        ("NEGATIVE", 0.75, "HIGH"),
        ("NEGATIVE", 0.98, "HIGH"),
        ("NEGATIVE", 0.7499, "MEDIUM"),
        ("MIXED", 0.10, "MEDIUM"),
        ("NEUTRAL", 0.0, "LOW"),
        ("POSITIVE", 0.0, "LOW"),
    ],
)
def test_classify_urgency(ctx, sentiment, negative, expected):
    assert ctx.module.classify_urgency(sentiment, {"Negative": negative}) == expected


def test_moderation_for_urgency(ctx):
    assert ctx.module.moderation_for_urgency("HIGH") == "FLAGGED"
    assert ctx.module.moderation_for_urgency("MEDIUM") == "APPROVED"
    assert ctx.module.moderation_for_urgency("LOW") == "APPROVED"


def test_truncate_utf8_respects_byte_limit_without_breaking_chars(ctx):
    text = "ñ" * 3000  # 2 bytes each -> 6000 bytes
    result = ctx.module.truncate_utf8(text, 4900)
    assert len(result.encode("utf-8")) <= 4900
    assert result == "ñ" * 2450

    odd = "a" + "ñ" * 3000  # boundary falls in the middle of a multibyte char
    result = ctx.module.truncate_utf8(odd, 4900)
    assert len(result.encode("utf-8")) <= 4900
    result.encode("utf-8").decode("utf-8")  # still valid UTF-8


def test_truncate_utf8_keeps_short_text(ctx):
    assert ctx.module.truncate_utf8("hola", 4900) == "hola"


def test_evaluate_moderation(ctx):
    assert ctx.module.evaluate_moderation([]) == ("APPROVED", [], [])
    status, reasons, details = ctx.module.evaluate_moderation(
        [
            {"Name": "Violence", "ParentName": "", "Confidence": 88.12345},
            {"Name": "Weapons", "ParentName": "Violence", "Confidence": 77.0},
        ]
    )
    assert status == "FLAGGED"
    assert reasons == ["Violence", "Weapons"]
    assert details[0] == {"name": "Violence", "parentName": "", "confidence": Decimal("88.12")}


@pytest.mark.parametrize(
    "key,expected",
    [
        (f"uploads/{USER_ID}/{MEDIA_ID}/cat.jpg", (USER_ID, MEDIA_ID, "cat.jpg")),
        (f"transcripts/{JOB_NAME}.json", None),
        (f"uploads/{USER_ID}/cat.jpg", None),
        (f"uploads//{MEDIA_ID}/cat.jpg", None),
    ],
)
def test_parse_upload_key(ctx, key, expected):
    assert ctx.module.parse_upload_key(key) == expected


def test_parse_job_name(ctx):
    assert ctx.module.parse_job_name(JOB_NAME) == (USER_ID, MEDIA_ID)
    assert ctx.module.parse_job_name("no-underscore") is None
    assert ctx.module.parse_job_name(None) is None


# --------------------------------------------------------------------------- #
# Images (S3 -> Rekognition)
# --------------------------------------------------------------------------- #
def test_image_approved(ctx):
    ctx.module.lambda_handler(s3_event(IMAGE_KEY), None)

    image = {"S3Object": {"Bucket": BUCKET, "Name": IMAGE_KEY}}
    ctx.rekognition.detect_moderation_labels.assert_called_once_with(Image=image, MinConfidence=70)
    ctx.rekognition.detect_labels.assert_called_once_with(Image=image, MaxLabels=10, MinConfidence=75)
    ctx.rekognition.detect_text.assert_called_once_with(Image=image)

    update = ctx.table.update_item.call_args.kwargs
    assert update["Key"] == {"userId": USER_ID, "mediaId": MEDIA_ID}
    assert update["ConditionExpression"] == "attribute_exists(userId)"

    attrs = _last_update(ctx)
    assert attrs["status"] == "COMPLETED"
    assert attrs["moderationStatus"] == "APPROVED"
    assert attrs["moderationReasons"] == []
    assert attrs["labels"] == [
        {"name": "Cat", "confidence": Decimal("98.12")},
        {"name": "Pet", "confidence": Decimal("91.5")},
    ]
    assert attrs["detectedText"] == [{"text": "HELLO WORLD", "confidence": Decimal("95.4")}]
    assert "updatedAt" in attrs


def test_image_flagged(ctx):
    ctx.rekognition.detect_moderation_labels.return_value = {
        "ModerationLabels": [{"Name": "Explicit Nudity", "ParentName": "", "Confidence": 93.2}]
    }
    ctx.module.lambda_handler(s3_event(IMAGE_KEY), None)

    attrs = _last_update(ctx)
    assert attrs["moderationStatus"] == "FLAGGED"
    assert attrs["moderationReasons"] == ["Explicit Nudity"]
    assert attrs["moderationLabels"][0]["confidence"] == Decimal("93.2")


def test_url_encoded_s3_key_is_decoded(ctx):
    encoded_key = f"uploads/{USER_ID}/{MEDIA_ID}/mi+foto%281%29.png"
    ctx.module.lambda_handler(s3_event(encoded_key), None)

    image = ctx.rekognition.detect_labels.call_args.kwargs["Image"]
    assert image["S3Object"]["Name"] == f"uploads/{USER_ID}/{MEDIA_ID}/mi foto(1).png"


def test_image_rekognition_error_marks_failed(ctx):
    ctx.rekognition.detect_moderation_labels.side_effect = client_error("InvalidImageFormatException")
    ctx.module.lambda_handler(s3_event(IMAGE_KEY), None)

    attrs = _last_update(ctx)
    assert attrs["status"] == "FAILED"
    assert "InvalidImageFormatException" in attrs["errorMessage"]


def test_unsupported_extension_marks_failed(ctx):
    ctx.module.lambda_handler(s3_event(f"uploads/{USER_ID}/{MEDIA_ID}/clip.gif"), None)
    attrs = _last_update(ctx)
    assert attrs["status"] == "FAILED"
    assert ".gif" in attrs["errorMessage"]


def test_objects_outside_uploads_prefix_are_ignored(ctx):
    ctx.module.lambda_handler(s3_event(f"transcripts/{JOB_NAME}.json"), None)
    ctx.rekognition.detect_labels.assert_not_called()
    ctx.transcribe.start_transcription_job.assert_not_called()
    ctx.table.update_item.assert_not_called()


def test_deleted_item_is_not_recreated(ctx):
    ctx.table.update_item.side_effect = client_error("ConditionalCheckFailedException", "UpdateItem")
    ctx.module.lambda_handler(s3_event(IMAGE_KEY), None)  # must not raise
    assert ctx.table.update_item.call_count == 1  # no extra FAILED update attempt


# --------------------------------------------------------------------------- #
# Audio (S3 -> Transcribe)
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("file_name,media_format", [("note.mp3", "mp3"), ("call.WAV", "wav")])
def test_audio_starts_transcription_job(ctx, file_name, media_format):
    key = f"uploads/{USER_ID}/{MEDIA_ID}/{file_name}"
    ctx.module.lambda_handler(s3_event(key), None)

    ctx.transcribe.start_transcription_job.assert_called_once_with(
        TranscriptionJobName=JOB_NAME,
        LanguageCode="es-ES",
        MediaFormat=media_format,
        Media={"MediaFileUri": f"s3://{BUCKET}/{key}"},
        OutputBucketName=BUCKET,
        OutputKey=f"transcripts/{JOB_NAME}.json",
    )
    attrs = _last_update(ctx)
    assert attrs["transcriptionJobName"] == JOB_NAME
    assert "status" not in attrs  # stays PROCESSING until EventBridge callback


def test_transcribe_language_is_configurable(ctx, monkeypatch):
    monkeypatch.setenv("TRANSCRIBE_LANGUAGE_CODE", "es-US")
    ctx.module.lambda_handler(s3_event(AUDIO_KEY), None)
    assert ctx.transcribe.start_transcription_job.call_args.kwargs["LanguageCode"] == "es-US"


def test_duplicate_s3_event_does_not_fail(ctx):
    ctx.transcribe.start_transcription_job.side_effect = client_error("ConflictException", "StartTranscriptionJob")
    ctx.module.lambda_handler(s3_event(AUDIO_KEY), None)
    ctx.table.update_item.assert_not_called()


def test_transcribe_start_error_marks_failed(ctx):
    ctx.transcribe.start_transcription_job.side_effect = client_error("LimitExceededException")
    ctx.module.lambda_handler(s3_event(AUDIO_KEY), None)
    attrs = _last_update(ctx)
    assert attrs["status"] == "FAILED"
    assert "LimitExceededException" in attrs["errorMessage"]


# --------------------------------------------------------------------------- #
# Audio (EventBridge -> Comprehend)
# --------------------------------------------------------------------------- #
def test_completed_negative_high_urgency_is_flagged(ctx):
    _set_transcript(ctx, "Estoy muy molesto, mi pedido nunca llegó y quiero un reembolso.")
    _set_sentiment(ctx, "NEGATIVE", negative=0.91234, neutral=0.05, positive=0.02, mixed=0.01766)

    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)

    ctx.s3.get_object.assert_called_once_with(Bucket=BUCKET, Key=f"transcripts/{JOB_NAME}.json")
    ctx.comprehend.detect_sentiment.assert_called_once()
    assert ctx.comprehend.detect_sentiment.call_args.kwargs["LanguageCode"] == "es"
    assert ctx.comprehend.detect_key_phrases.call_args.kwargs["LanguageCode"] == "es"

    assert ctx.table.update_item.call_args.kwargs["Key"] == {"userId": USER_ID, "mediaId": MEDIA_ID}
    attrs = _last_update(ctx)
    assert attrs["status"] == "COMPLETED"
    assert attrs["transcript"].startswith("Estoy muy molesto")
    assert attrs["sentiment"] == "NEGATIVE"
    assert attrs["sentimentScores"]["Negative"] == Decimal("0.9123")
    assert all(isinstance(v, Decimal) for v in attrs["sentimentScores"].values())
    assert attrs["keyPhrases"] == ["mi pedido", "reembolso"]
    assert attrs["urgency"] == "HIGH"
    assert attrs["moderationStatus"] == "FLAGGED"


@pytest.mark.parametrize(
    "sentiment,negative,urgency",
    [("NEGATIVE", 0.6, "MEDIUM"), ("MIXED", 0.3, "MEDIUM"), ("POSITIVE", 0.0, "LOW"), ("NEUTRAL", 0.1, "LOW")],
)
def test_completed_other_urgencies_are_approved(ctx, sentiment, negative, urgency):
    _set_transcript(ctx, "Hola, quería consultar el estado de mi pedido.")
    _set_sentiment(ctx, sentiment, negative=negative)

    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)

    attrs = _last_update(ctx)
    assert attrs["urgency"] == urgency
    assert attrs["moderationStatus"] == "APPROVED"


def test_completed_empty_transcript_skips_comprehend(ctx):
    _set_transcript(ctx, "   ")
    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)

    ctx.comprehend.detect_sentiment.assert_not_called()
    ctx.comprehend.detect_key_phrases.assert_not_called()
    attrs = _last_update(ctx)
    assert attrs["status"] == "COMPLETED"
    assert attrs["transcript"] == ""
    assert attrs["sentiment"] == "NEUTRAL"
    assert attrs["urgency"] == "LOW"
    assert attrs["keyPhrases"] == []
    assert attrs["moderationStatus"] == "APPROVED"


def test_completed_long_transcript_is_truncated_for_comprehend(ctx):
    long_text = "atención " * 1000  # ~10,000 bytes
    _set_transcript(ctx, long_text)
    _set_sentiment(ctx, "NEUTRAL", neutral=0.9)

    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)

    for call in (ctx.comprehend.detect_sentiment.call_args, ctx.comprehend.detect_key_phrases.call_args):
        assert len(call.kwargs["Text"].encode("utf-8")) <= 4900
    assert _last_update(ctx)["transcript"] == long_text.strip()  # full text is still stored


def test_failed_job_with_reason_marks_failed(ctx):
    ctx.module.lambda_handler(
        transcribe_event(JOB_NAME, "FAILED", failure_reason="The media format is not supported."), None
    )
    ctx.comprehend.detect_sentiment.assert_not_called()
    attrs = _last_update(ctx)
    assert attrs["status"] == "FAILED"
    assert attrs["errorMessage"] == "Transcribe: The media format is not supported."


def test_failed_job_without_reason_fetches_it(ctx):
    ctx.transcribe.get_transcription_job.return_value = {
        "TranscriptionJob": {"TranscriptionJobName": JOB_NAME, "FailureReason": "Invalid sample rate."}
    }
    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "FAILED"), None)

    ctx.transcribe.get_transcription_job.assert_called_once_with(TranscriptionJobName=JOB_NAME)
    assert _last_update(ctx)["errorMessage"] == "Transcribe: Invalid sample rate."


def test_comprehend_error_marks_failed(ctx):
    _set_transcript(ctx, "Texto de prueba")
    ctx.comprehend.detect_sentiment.side_effect = client_error("TextSizeLimitExceededException")

    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)

    attrs = _last_update(ctx)
    assert attrs["status"] == "FAILED"
    assert "TextSizeLimitExceededException" in attrs["errorMessage"]


def test_missing_transcript_file_marks_failed(ctx):
    ctx.s3.get_object.side_effect = client_error("NoSuchKey", "GetObject")
    ctx.module.lambda_handler(transcribe_event(JOB_NAME, "COMPLETED"), None)
    assert _last_update(ctx)["status"] == "FAILED"


def test_unexpected_job_name_is_ignored(ctx):
    ctx.module.lambda_handler(transcribe_event("manual-job", "COMPLETED"), None)
    ctx.s3.get_object.assert_not_called()
    ctx.table.update_item.assert_not_called()


def test_unsupported_event_is_ignored(ctx):
    assert ctx.module.lambda_handler({"foo": "bar"}, None) == {"processed": 0}
    ctx.table.update_item.assert_not_called()
