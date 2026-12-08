variable "table_name" {
  description = "DynamoDB table name."
  type        = string
}

variable "enable_point_in_time_recovery" {
  description = "Enable PITR backups."
  type        = bool
  default     = false
}
