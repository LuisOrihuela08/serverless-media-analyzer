data "aws_caller_identity" "current" {}

locals {
  name_prefix = "${var.project_name}-${var.environment}"
  account_id  = data.aws_caller_identity.current.account_id

  # Browser origins allowed by S3 CORS and API Gateway CORS.
  allowed_origins = distinct(concat([module.amplify.branch_url], var.extra_cors_origins))
}

# --------------------------------------------------------------------------- #
# Frontend hosting (created first: its URL feeds the CORS configuration)
# --------------------------------------------------------------------------- #
module "amplify" {
  source      = "./modules/amplify"
  name_prefix = local.name_prefix
}

# --------------------------------------------------------------------------- #
# Data & identity
# --------------------------------------------------------------------------- #
module "s3" {
  source = "./modules/s3"

  bucket_name                 = "${local.name_prefix}-media-${local.account_id}"
  cors_allowed_origins        = local.allowed_origins
  transcripts_expiration_days = var.transcripts_expiration_days
}

module "dynamodb" {
  source = "./modules/dynamodb"

  table_name                    = "${local.name_prefix}-MediaAnalysisResults"
  enable_point_in_time_recovery = var.enable_point_in_time_recovery
}

module "cognito" {
  source      = "./modules/cognito"
  name_prefix = local.name_prefix
}

# --------------------------------------------------------------------------- #
# Compute (Lambdas + S3 notifications + EventBridge)
# --------------------------------------------------------------------------- #
module "lambdas" {
  source = "./modules/lambdas"

  name_prefix        = local.name_prefix
  aws_region         = var.aws_region
  account_id         = local.account_id
  lambdas_source_dir = "${path.root}/../../lambdas"
  build_dir          = "${path.root}/builds"

  bucket_name = module.s3.bucket_name
  bucket_arn  = module.s3.bucket_arn
  table_name  = module.dynamodb.table_name
  table_arn   = module.dynamodb.table_arn

  transcribe_language_code   = var.transcribe_language_code
  comprehend_language_code   = var.comprehend_language_code
  upload_url_expires_seconds = var.upload_url_expires_seconds
  log_retention_days         = var.log_retention_days
}

# --------------------------------------------------------------------------- #
# HTTP API + Cognito JWT authorizer
# --------------------------------------------------------------------------- #
module "api_gateway" {
  source = "./modules/api_gateway"

  name_prefix          = local.name_prefix
  cors_allowed_origins = local.allowed_origins
  log_retention_days   = var.log_retention_days

  jwt_issuer   = module.cognito.issuer_url
  jwt_audience = [module.cognito.user_pool_client_id]

  throttling_burst_limit = var.api_throttling_burst_limit
  throttling_rate_limit  = var.api_throttling_rate_limit

  routes = {
    "POST /upload-url" = {
      function_name = module.lambdas.functions["generate_upload_url"].function_name
      invoke_arn    = module.lambdas.functions["generate_upload_url"].invoke_arn
    }
    "GET /media" = {
      function_name = module.lambdas.functions["get_results"].function_name
      invoke_arn    = module.lambdas.functions["get_results"].invoke_arn
    }
    "DELETE /media/{mediaId}" = {
      function_name = module.lambdas.functions["delete_media"].function_name
      invoke_arn    = module.lambdas.functions["delete_media"].invoke_arn
    }
  }
}
