output "aws_region" {
  description = "AWS region of the deployment."
  value       = var.aws_region
}

output "api_url" {
  description = "Base URL of the HTTP API (VITE_API_URL)."
  value       = module.api_gateway.api_endpoint
}

output "cognito_user_pool_id" {
  description = "Cognito User Pool ID (VITE_COGNITO_USER_POOL_ID)."
  value       = module.cognito.user_pool_id
}

output "cognito_user_pool_client_id" {
  description = "Cognito App Client ID (VITE_COGNITO_CLIENT_ID)."
  value       = module.cognito.user_pool_client_id
}

output "media_bucket_name" {
  description = "S3 bucket for uploads and transcripts."
  value       = module.s3.bucket_name
}

output "dynamodb_table_name" {
  description = "DynamoDB results table."
  value       = module.dynamodb.table_name
}

output "lambda_function_names" {
  description = "Deployed Lambda function names."
  value       = { for k, f in module.lambdas.functions : k => f.function_name }
}

output "amplify_app_id" {
  description = "Amplify app ID (used by the CD pipeline to deploy the frontend)."
  value       = module.amplify.app_id
}

output "amplify_branch_name" {
  description = "Amplify branch receiving manual deployments."
  value       = module.amplify.branch_name
}

output "frontend_url" {
  description = "Public URL of the frontend."
  value       = module.amplify.branch_url
}
