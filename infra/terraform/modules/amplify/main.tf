resource "aws_amplify_app" "frontend" {
  name     = "${var.name_prefix}-frontend"
  platform = "WEB"

  # SPA fallback so React routes always serve index.html.
  custom_rule {
    source = "</^[^.]+$|\\.(?!(css|gif|ico|jpg|jpeg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|mp3|wav)$)([^.]+$)/>"
    status = "200"
    target = "/index.html"
  }
}

# Manual deployment branch: GitHub Actions builds the Vite bundle with the
# Terraform outputs (API URL, Cognito IDs) and deploys the zip via Amplify API.
resource "aws_amplify_branch" "main" {
  app_id      = aws_amplify_app.frontend.id
  branch_name = var.branch_name
  stage       = var.stage

  enable_auto_build = false
}
