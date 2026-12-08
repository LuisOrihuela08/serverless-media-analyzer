data "aws_partition" "current" {}

locals {
  partition       = data.aws_partition.current.partition
  uploads_arn     = "${var.bucket_arn}/uploads/*"
  transcripts_arn = "${var.bucket_arn}/transcripts/*"

  common_environment = {
    TABLE_NAME  = var.table_name
    BUCKET_NAME = var.bucket_name
    LOG_LEVEL   = var.log_level
  }

  # One entry per Lambda: runtime settings + least-privilege IAM statements.
  functions = {
    generate_upload_url = {
      description = "POST /upload-url - creates the PROCESSING item and a pre-signed S3 PUT URL"
      timeout     = 10
      memory_size = 256
      environment = {
        UPLOAD_URL_EXPIRES_SECONDS = tostring(var.upload_url_expires_seconds)
      }
      statements = [
        { sid = "CreateResultItem", actions = ["dynamodb:PutItem"], resources = [var.table_arn] },
        # The pre-signed URL is signed with this role, so it needs PutObject on uploads/ only.
        { sid = "PresignUpload", actions = ["s3:PutObject"], resources = [local.uploads_arn] },
      ]
    }

    media_processor = {
      description = "S3 + EventBridge - Rekognition / Transcribe / Comprehend analysis"
      timeout     = 60
      memory_size = 512
      environment = {
        TRANSCRIBE_LANGUAGE_CODE = var.transcribe_language_code
        COMPREHEND_LANGUAGE_CODE = var.comprehend_language_code
      }
      statements = [
        { sid = "UpdateResultItem", actions = ["dynamodb:UpdateItem"], resources = [var.table_arn] },
        # Rekognition (S3Object) and Transcribe (MediaFileUri) read with the caller's permissions.
        { sid = "ReadMedia", actions = ["s3:GetObject"], resources = [local.uploads_arn, local.transcripts_arn] },
        # Transcribe writes OutputKey using the caller's permissions.
        { sid = "WriteTranscripts", actions = ["s3:PutObject"], resources = [local.transcripts_arn] },
        {
          sid       = "TranscribeJobs"
          actions   = ["transcribe:StartTranscriptionJob", "transcribe:GetTranscriptionJob"]
          resources = ["arn:${local.partition}:transcribe:${var.aws_region}:${var.account_id}:transcription-job/*"]
        },
        # Rekognition / Comprehend detect* APIs do not support resource-level permissions.
        {
          sid       = "RekognitionAnalysis"
          actions   = ["rekognition:DetectLabels", "rekognition:DetectModerationLabels", "rekognition:DetectText"]
          resources = ["*"]
        },
        {
          sid       = "ComprehendAnalysis"
          actions   = ["comprehend:DetectSentiment", "comprehend:DetectKeyPhrases"]
          resources = ["*"]
        },
      ]
    }

    get_results = {
      description = "GET /media - lists the user's items with pre-signed preview URLs"
      timeout     = 10
      memory_size = 256
      environment = {}
      statements = [
        { sid = "QueryUserItems", actions = ["dynamodb:Query"], resources = [var.table_arn] },
        { sid = "PresignPreview", actions = ["s3:GetObject"], resources = [local.uploads_arn] },
      ]
    }

    delete_media = {
      description = "DELETE /media/{mediaId} - removes S3 objects and the DynamoDB item"
      timeout     = 10
      memory_size = 256
      environment = {}
      statements = [
        { sid = "ReadAndDeleteItem", actions = ["dynamodb:GetItem", "dynamodb:DeleteItem"], resources = [var.table_arn] },
        { sid = "DeleteMedia", actions = ["s3:DeleteObject"], resources = [local.uploads_arn, local.transcripts_arn] },
      ]
    }
  }
}

# --------------------------------------------------------------------------- #
# Packaging: plain .zip with handler.py (boto3 comes from the Python 3.12 runtime)
# --------------------------------------------------------------------------- #
data "archive_file" "fn" {
  for_each = local.functions

  type        = "zip"
  source_file = "${var.lambdas_source_dir}/${each.key}/handler.py"
  output_path = "${var.build_dir}/${each.key}.zip"
}

# --------------------------------------------------------------------------- #
# Logs
# --------------------------------------------------------------------------- #
resource "aws_cloudwatch_log_group" "fn" {
  for_each = local.functions

  name              = "/aws/lambda/${var.name_prefix}-${replace(each.key, "_", "-")}"
  retention_in_days = var.log_retention_days
}

# --------------------------------------------------------------------------- #
# IAM: one role per function (least privilege)
# --------------------------------------------------------------------------- #
data "aws_iam_policy_document" "assume_lambda" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "fn" {
  for_each = local.functions

  name               = "${var.name_prefix}-${replace(each.key, "_", "-")}-role"
  assume_role_policy = data.aws_iam_policy_document.assume_lambda.json
}

data "aws_iam_policy_document" "fn" {
  for_each = local.functions

  statement {
    sid       = "WriteOwnLogs"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.fn[each.key].arn}:*"]
  }

  dynamic "statement" {
    for_each = each.value.statements

    content {
      sid       = statement.value.sid
      actions   = statement.value.actions
      resources = statement.value.resources
    }
  }
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions

  name   = "least-privilege"
  role   = aws_iam_role.fn[each.key].id
  policy = data.aws_iam_policy_document.fn[each.key].json
}

# --------------------------------------------------------------------------- #
# Functions
# --------------------------------------------------------------------------- #
resource "aws_lambda_function" "fn" {
  for_each = local.functions

  function_name = "${var.name_prefix}-${replace(each.key, "_", "-")}"
  description   = each.value.description
  role          = aws_iam_role.fn[each.key].arn

  runtime       = "python3.12"
  architectures = ["arm64"]
  handler       = "handler.lambda_handler"
  timeout       = each.value.timeout
  memory_size   = each.value.memory_size

  filename         = data.archive_file.fn[each.key].output_path
  source_code_hash = data.archive_file.fn[each.key].output_base64sha256

  environment {
    variables = merge(local.common_environment, each.value.environment)
  }

  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.fn[each.key].name
  }

  depends_on = [aws_iam_role_policy.fn]
}

# Async invocations (S3 / EventBridge): limited retries, events expire after 1h.
resource "aws_lambda_function_event_invoke_config" "media_processor" {
  function_name                = aws_lambda_function.fn["media_processor"].function_name
  maximum_retry_attempts       = 2
  maximum_event_age_in_seconds = 3600
}

# --------------------------------------------------------------------------- #
# Trigger 1: S3 ObjectCreated on uploads/ only (anti-loop: transcripts/ excluded)
# --------------------------------------------------------------------------- #
resource "aws_lambda_permission" "s3_invoke_processor" {
  statement_id   = "AllowS3Invoke"
  action         = "lambda:InvokeFunction"
  function_name  = aws_lambda_function.fn["media_processor"].function_name
  principal      = "s3.amazonaws.com"
  source_arn     = var.bucket_arn
  source_account = var.account_id
}

resource "aws_s3_bucket_notification" "uploads" {
  bucket = var.bucket_name

  lambda_function {
    lambda_function_arn = aws_lambda_function.fn["media_processor"].arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "uploads/"
  }

  depends_on = [aws_lambda_permission.s3_invoke_processor]
}

# --------------------------------------------------------------------------- #
# Trigger 2: EventBridge - Transcribe job COMPLETED | FAILED
# --------------------------------------------------------------------------- #
resource "aws_cloudwatch_event_rule" "transcribe_state_change" {
  name        = "${var.name_prefix}-transcribe-job-state"
  description = "Routes Transcribe COMPLETED/FAILED events to media_processor"

  event_pattern = jsonencode({
    source      = ["aws.transcribe"]
    detail-type = ["Transcribe Job State Change"]
    detail = {
      TranscriptionJobStatus = ["COMPLETED", "FAILED"]
    }
  })
}

resource "aws_cloudwatch_event_target" "transcribe_to_processor" {
  rule = aws_cloudwatch_event_rule.transcribe_state_change.name
  arn  = aws_lambda_function.fn["media_processor"].arn

  retry_policy {
    maximum_retry_attempts       = 3
    maximum_event_age_in_seconds = 3600
  }
}

resource "aws_lambda_permission" "events_invoke_processor" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn["media_processor"].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.transcribe_state_change.arn
}
