variable "name_prefix" {
  description = "Prefix for resource names."
  type        = string
}

variable "aws_region" {
  description = "AWS region (used to scope Transcribe job ARNs)."
  type        = string
}

variable "account_id" {
  description = "AWS account ID."
  type        = string
}

variable "lambdas_source_dir" {
  description = "Path to the repository lambdas/ folder."
  type        = string
}

variable "build_dir" {
  description = "Directory where the .zip packages are written."
  type        = string
}

variable "bucket_name" {
  type = string
}

variable "bucket_arn" {
  type = string
}

variable "table_name" {
  type = string
}

variable "table_arn" {
  type = string
}

variable "transcribe_language_code" {
  type    = string
  default = "es-ES"
}

variable "comprehend_language_code" {
  type    = string
  default = "es"
}

variable "upload_url_expires_seconds" {
  type    = number
  default = 300
}

variable "log_retention_days" {
  type    = number
  default = 14
}

variable "log_level" {
  type    = string
  default = "INFO"
}
