output "user_pool_id" {
  value = aws_cognito_user_pool.this.id
}

output "user_pool_arn" {
  value = aws_cognito_user_pool.this.arn
}

output "user_pool_client_id" {
  value = aws_cognito_user_pool_client.spa.id
}

output "issuer_url" {
  description = "JWT issuer used by the API Gateway authorizer."
  value       = "https://${aws_cognito_user_pool.this.endpoint}"
}
