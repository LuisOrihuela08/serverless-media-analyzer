variable "bucket_name" {
  description = "Globally unique bucket name."
  type        = string
}

variable "cors_allowed_origins" {
  description = "Browser origins allowed to PUT/GET through pre-signed URLs."
  type        = list(string)
}

variable "transcripts_expiration_days" {
  description = "Days before objects under transcripts/ expire."
  type        = number
  default     = 7
}

variable "force_destroy" {
  description = "Delete all objects when destroying the bucket."
  type        = bool
  default     = true
}
