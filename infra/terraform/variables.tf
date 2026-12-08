variable "project_name" {
  description = "Project name, used as prefix for every resource."
  type        = string
  default     = "media-analyzer"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,20}$", var.project_name))
    error_message = "project_name must be 3-21 chars: lowercase letters, digits and hyphens."
  }
}

variable "environment" {
  description = "Deployment environment (dev, staging, prod)."
  type        = string
  default     = "dev"

  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be one of: dev, staging, prod."
  }
}

variable "aws_region" {
  description = "AWS region. Must support Rekognition, Transcribe and Comprehend."
  type        = string
  default     = "us-east-1"
}

variable "extra_cors_origins" {
  description = "Additional allowed browser origins (e.g. local Vite dev server). The Amplify URL is always allowed."
  type        = list(string)
  default     = ["http://localhost:5173"]
}

variable "log_retention_days" {
  description = "CloudWatch Logs retention for Lambdas and API Gateway."
  type        = number
  default     = 14
}

variable "transcribe_language_code" {
  description = "Amazon Transcribe language code."
  type        = string
  default     = "es-ES"
}

variable "comprehend_language_code" {
  description = "Amazon Comprehend language code."
  type        = string
  default     = "es"
}

variable "transcripts_expiration_days" {
  description = "Days before raw Transcribe outputs under transcripts/ are deleted (the text is already stored in DynamoDB)."
  type        = number
  default     = 7
}

variable "upload_url_expires_seconds" {
  description = "Validity of the pre-signed PUT URL."
  type        = number
  default     = 300
}

variable "api_throttling_burst_limit" {
  description = "API Gateway burst limit (protects the free tier / budget)."
  type        = number
  default     = 20
}

variable "api_throttling_rate_limit" {
  description = "API Gateway steady-state requests per second."
  type        = number
  default     = 10
}

variable "enable_point_in_time_recovery" {
  description = "Enable DynamoDB PITR (adds cost)."
  type        = bool
  default     = false
}

variable "extra_tags" {
  description = "Extra tags applied to every resource."
  type        = map(string)
  default     = {}
}
