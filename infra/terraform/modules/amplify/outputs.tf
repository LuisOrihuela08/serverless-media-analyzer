output "app_id" {
  value = aws_amplify_app.frontend.id
}

output "default_domain" {
  value = aws_amplify_app.frontend.default_domain
}

output "branch_name" {
  value = aws_amplify_branch.main.branch_name
}

output "branch_url" {
  description = "Public HTTPS URL of the Amplify branch."
  value       = "https://${aws_amplify_branch.main.branch_name}.${aws_amplify_app.frontend.default_domain}"
}
