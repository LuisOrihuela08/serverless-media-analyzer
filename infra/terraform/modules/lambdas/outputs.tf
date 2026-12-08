output "functions" {
  description = "Map of function key => { function_name, arn, invoke_arn, role_arn }."
  value = {
    for k, f in aws_lambda_function.fn : k => {
      function_name = f.function_name
      arn           = f.arn
      invoke_arn    = f.invoke_arn
      role_arn      = aws_iam_role.fn[k].arn
    }
  }
}

output "transcribe_rule_arn" {
  value = aws_cloudwatch_event_rule.transcribe_state_change.arn
}
