variable "name_prefix" {
  description = "Prefix for resource names."
  type        = string
}

variable "branch_name" {
  description = "Amplify branch name used for deployments."
  type        = string
  default     = "main"
}

variable "stage" {
  description = "Amplify branch stage (PRODUCTION, DEVELOPMENT, BETA, EXPERIMENTAL)."
  type        = string
  default     = "PRODUCTION"
}
