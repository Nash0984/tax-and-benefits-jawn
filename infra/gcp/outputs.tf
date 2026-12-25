output "artifact_registry_repository_url" {
  description = "Docker image repository URL in Google Artifact Registry."
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.portfolio.repository_id}"
}

output "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name for Cloud Run Unix socket mounts."
  value       = google_sql_database_instance.portfolio.connection_name
}

output "agency_documents_bucket" {
  description = "Cloud Storage bucket holding agency-prefixed documents."
  value       = google_storage_bucket.agency_documents.name
}

output "qc_artifacts_bucket" {
  description = "Isolated Cloud Storage bucket for the SNAP QC sidecar."
  value       = google_storage_bucket.qc_artifacts.name
}

output "tax_and_benefits_jawn_url" {
  description = "Cloud Run HTTPS endpoint for tax-and-benefits-jawn."
  value       = one(google_cloud_run_v2_service.tax_and_benefits_jawn[*].uri)
}

output "portfolio_service_urls" {
  description = "Cloud Run HTTPS endpoints for the other deployed portfolio services."
  value       = { for key, svc in google_cloud_run_v2_service.portfolio_services : key => svc.uri }
}
