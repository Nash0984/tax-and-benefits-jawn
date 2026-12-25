variable "project_id" {
  description = "Approved Google Cloud project ID for the portfolio deployment."
  type        = string
}

variable "region" {
  description = "Primary Google Cloud region (for example us-east1)."
  type        = string
  default     = "us-east1"
}

variable "environment" {
  description = "Deployment environment label (development or staging; production requires separate approval)."
  type        = string
  default     = "staging"

  validation {
    condition     = contains(["development", "staging"], var.environment)
    error_message = "This foundation targets development or staging only; production cutover requires separate explicit approval."
  }
}

variable "artifact_registry_repository" {
  description = "Artifact Registry Docker repository ID for portfolio container images."
  type        = string
  default     = "civic-portfolio"
}

variable "image_tag" {
  description = "Immutable container image tag (such as a Git SHA) to deploy to Cloud Run services."
  type        = string
  default     = "latest"
}

variable "cloud_sql_tier" {
  description = "Cloud SQL PostgreSQL machine tier."
  type        = string
  default     = "db-custom-1-3840"
}

variable "neutral_hostnames" {
  description = "Comma-separated neutral hostnames allowed by tax-and-benefits-jawn on Cloud Run."
  type        = string
  default     = ""
}

variable "alert_notification_channels" {
  description = "Optional Cloud Monitoring notification channel resource names."
  type        = list(string)
  default     = []
}

variable "deploy_apps" {
  description = "Apps whose Cloud Run resources to create: tax_and_benefits_jawn or a portfolio service key. Leave empty on the first apply, before any image or secret value exists."
  type        = set(string)
  default     = []
}
