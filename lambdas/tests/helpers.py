"""Shared test helpers (imported by the test modules)."""

import base64
import importlib.util
import json
from pathlib import Path

from botocore.exceptions import ClientError

LAMBDAS_DIR = Path(__file__).resolve().parents[1]

USER_ID = "11111111-2222-3333-4444-555555555555"
OTHER_USER_ID = "99999999-8888-7777-6666-555555555555"
MEDIA_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
BUCKET = "test-media-bucket"
TABLE = "MediaAnalysisResults"


def load_handler(function_name):
    """Load lambdas/<function_name>/handler.py as an isolated, fresh module."""
    path = LAMBDAS_DIR / function_name / "handler.py"
    spec = importlib.util.spec_from_file_location(f"{function_name}_handler", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def api_event(user_id=USER_ID, body=None, query=None, path_params=None, base64_body=False):
    """Minimal API Gateway HTTP API (payload v2) event with Cognito JWT claims."""
    event = {"version": "2.0", "requestContext": {"http": {"method": "GET"}}}
    if user_id is not None:
        event["requestContext"]["authorizer"] = {"jwt": {"claims": {"sub": user_id}}}
    if body is not None:
        raw = body if isinstance(body, str) else json.dumps(body)
        if base64_body:
            raw = base64.b64encode(raw.encode("utf-8")).decode("ascii")
            event["isBase64Encoded"] = True
        event["body"] = raw
    if query is not None:
        event["queryStringParameters"] = query
    if path_params is not None:
        event["pathParameters"] = path_params
    return event


def s3_event(key, bucket=BUCKET):
    return {
        "Records": [
            {
                "eventSource": "aws:s3",
                "eventName": "ObjectCreated:Put",
                "s3": {"bucket": {"name": bucket}, "object": {"key": key}},
            }
        ]
    }


def transcribe_event(job_name, status, failure_reason=None):
    detail = {"TranscriptionJobName": job_name, "TranscriptionJobStatus": status}
    if failure_reason:
        detail["FailureReason"] = failure_reason
    return {"source": "aws.transcribe", "detail-type": "Transcribe Job State Change", "detail": detail}


def client_error(code, operation="Operation"):
    return ClientError({"Error": {"Code": code, "Message": f"{code} (mocked)"}}, operation)


def updated_attributes(update_call):
    """Rebuild {attribute: value} from a mocked Table.update_item call."""
    kwargs = update_call.kwargs
    names = kwargs["ExpressionAttributeNames"]
    values = kwargs["ExpressionAttributeValues"]
    return {names[f"#a{i}"]: values[f":v{i}"] for i in range(len(names))}


def body_of(response):
    return json.loads(response["body"])
