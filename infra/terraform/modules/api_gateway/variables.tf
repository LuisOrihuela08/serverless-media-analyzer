variable "name_prefix" {
  description = "Prefix for resource names."
  type        = string
}

variable "cors_allowed_origins" {
  description = "Allowed CORS origins for the HTTP API."
  type        = list(string)
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention for API Gateway access logs."
  type        = number
  default     = 14
}

variable "jwt_issuer" {
  description = "Cognito User Pool JWT issuer URL."
  type        = string
}

variable "jwt_audience" {
  description = "Allowed JWT audiences (Cognito App Client IDs)."
  type        = list(string)
}

variable "throttling_burst_limit" {
  description = "Default route burst limit."
  type        = number
  default     = 20
}

variable "throttling_rate_limit" {
  description = "Default route steady-state requests per second."
  type        = number
  default     = 10
}

variable "routes" {
  description = "Map of HTTP API route keys (e.g. 'POST /upload-url') to Lambda targets."
  type = map(object({
    function_name = string
    invoke_arn    = string
  }))
}
