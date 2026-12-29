locals {
  name_prefix = "civic-${var.environment}"
  common_labels = {
    managed_by  = "terraform"
    portfolio   = "civic-benefits-tax"
    environment = var.environment
  }

  required_apis = toset([
    "artifactregistry.googleapis.com",
    "cloudbuild.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "logging.googleapis.com",
    "monitoring.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
    "storage.googleapis.com",
  ])

  runtime_service_accounts = {
    jawn_platform     = "jawn-platform-sa"
    partner_reporting = "partner-reporting-sa"
    qc_platform       = "qc-platform-sa"
    policy_system     = "policy-system-sa"
    rules_api         = "rules-api-sa"
    vita_tax_prep     = "vita-tax-prep-sa"
    tax_roundtable    = "tax-roundtable-sa"
    aps_services      = "aps-services-sa"
  }

  secret_definitions = {
    jawn_database_url                 = { id = "${local.name_prefix}-jawn-database-url", accessor = "jawn_platform" }
    jawn_clerk_secret_key             = { id = "${local.name_prefix}-jawn-clerk-secret-key", accessor = "jawn_platform" }
    jawn_clerk_publishable_key        = { id = "${local.name_prefix}-jawn-clerk-publishable-key", accessor = "jawn_platform" }
    jawn_rate_limit_secret            = { id = "${local.name_prefix}-jawn-rate-limit-secret", accessor = "jawn_platform" }
    jawn_resend_staff_invite_senders  = { id = "${local.name_prefix}-jawn-resend-staff-invite-senders", accessor = "jawn_platform" }
    partner_reporting_database_url    = { id = "${local.name_prefix}-partner-reporting-database-url", accessor = "partner_reporting" }
    partner_reporting_session         = { id = "${local.name_prefix}-partner-reporting-session-secret", accessor = "partner_reporting" }
    qc_platform_database_url          = { id = "${local.name_prefix}-qc-platform-database-url", accessor = "qc_platform" }
    qc_platform_session_secret        = { id = "${local.name_prefix}-qc-platform-session-secret", accessor = "qc_platform" }
    policy_system_database_url        = { id = "${local.name_prefix}-policy-system-database-url", accessor = "policy_system" }
    rules_publishing_database_url     = { id = "${local.name_prefix}-rules-publishing-database-url", accessor = "rules_api" }
    vita_tax_prep_database_url        = { id = "${local.name_prefix}-vita-tax-prep-database-url", accessor = "vita_tax_prep" }
    tax_roundtable_database_url       = { id = "${local.name_prefix}-tax-roundtable-database-url", accessor = "tax_roundtable" }
    aps_mailer_api_key                = { id = "${local.name_prefix}-aps-mailer-api-key", accessor = "aps_services" }
  }

  isolated_databases = toset([
    "jawn_platform",
    "partner_reporting",
    "qc_platform",
    "policy_system",
    "vita_tax_prep",
    "tax_roundtable",
  ])

  image_base = "${var.region}-docker.pkg.dev/${var.project_id}/${var.artifact_registry_repository}"
}

resource "google_project_service" "required" {
  for_each           = local.required_apis
  service            = each.value
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "portfolio" {
  location      = var.region
  repository_id = var.artifact_registry_repository
  description   = "Container images for the in-scope public-benefits and tax portfolio."
  format        = "DOCKER"
  labels        = local.common_labels

  depends_on = [google_project_service.required]
}

resource "google_service_account" "runtime" {
  for_each     = local.runtime_service_accounts
  account_id   = "${each.value}-${var.environment}"
  display_name = "Least-privilege runtime identity for ${each.key} (${var.environment})"

  depends_on = [google_project_service.required]
}

resource "google_project_iam_member" "runtime_logging" {
  for_each = google_service_account.runtime
  project  = var.project_id
  role     = "roles/logging.logWriter"
  member   = "serviceAccount:${each.value.email}"
}

resource "google_project_iam_member" "runtime_metrics" {
  for_each = google_service_account.runtime
  project  = var.project_id
  role     = "roles/monitoring.metricWriter"
  member   = "serviceAccount:${each.value.email}"
}

resource "google_project_iam_member" "sql_clients" {
  for_each = local.isolated_databases
  project  = var.project_id
  role     = "roles/cloudsql.client"
  member   = "serviceAccount:${google_service_account.runtime[each.value].email}"
}

resource "google_secret_manager_secret" "portfolio" {
  for_each  = local.secret_definitions
  secret_id = each.value.id
  labels    = local.common_labels

  replication {
    auto {}
  }

  depends_on = [google_project_service.required]
}

resource "google_secret_manager_secret_iam_member" "runtime_access" {
  for_each  = local.secret_definitions
  secret_id = google_secret_manager_secret.portfolio[each.key].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime[each.value.accessor].email}"
}

resource "google_sql_database_instance" "portfolio" {
  name                = "${local.name_prefix}-pg16"
  database_version    = "POSTGRES_16"
  region              = var.region
  deletion_protection = false

  settings {
    tier              = var.cloud_sql_tier
    availability_type = "ZONAL"
    disk_autoresize   = true
    user_labels       = local.common_labels

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }

    ip_configuration {
      ssl_mode = "ENCRYPTED_ONLY"
    }
  }

  depends_on = [google_project_service.required]
}

resource "google_sql_database" "isolated" {
  for_each = local.isolated_databases
  name     = each.value
  instance = google_sql_database_instance.portfolio.name
}

resource "google_storage_bucket" "agency_documents" {
  name                        = "${var.project_id}-${local.name_prefix}-agency-documents"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  labels                      = local.common_labels

  versioning {
    enabled = true
  }

  depends_on = [google_project_service.required]
}

resource "google_storage_bucket_iam_member" "jawn_documents_access" {
  bucket = google_storage_bucket.agency_documents.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.runtime["jawn_platform"].email}"
}

resource "google_storage_bucket_iam_member" "partner_documents_access" {
  bucket = google_storage_bucket.agency_documents.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.runtime["partner_reporting"].email}"
}

resource "google_storage_bucket" "qc_artifacts" {
  name                        = "${var.project_id}-${local.name_prefix}-qc-artifacts"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  labels                      = local.common_labels

  versioning {
    enabled = true
  }

  depends_on = [google_project_service.required]
}

resource "google_storage_bucket_iam_member" "qc_artifacts_access" {
  bucket = google_storage_bucket.qc_artifacts.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.runtime["qc_platform"].email}"
}

resource "google_storage_bucket" "static_sites" {
  for_each                    = toset(["graham-site", "aps-site"])
  name                        = "${var.project_id}-${local.name_prefix}-${each.value}"
  location                    = var.region
  uniform_bucket_level_access = true
  labels                      = local.common_labels

  website {
    main_page_suffix = "index.html"
    not_found_page   = "404.html"
  }

  depends_on = [google_project_service.required]
}

resource "google_cloud_run_v2_service" "tax_and_benefits_jawn" {
  count    = contains(var.deploy_apps, "tax_and_benefits_jawn") ? 1 : 0
  name     = "${local.name_prefix}-tax-and-benefits-jawn"
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"
  labels   = local.common_labels

  template {
    service_account = google_service_account.runtime["jawn_platform"].email

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [google_sql_database_instance.portfolio.connection_name]
      }
    }

    containers {
      image = "${local.image_base}/tax-and-benefits-jawn:${var.image_tag}"

      ports {
        container_port = 8080
      }

      env {
        name  = "APP_ENV"
        value = var.environment
      }
      env {
        name  = "LOG_FORMAT"
        value = "json"
      }
      env {
        name  = "TRUST_PROXY"
        value = "true"
      }
      env {
        name  = "DOCUMENT_STORAGE_BACKEND"
        value = "gcs"
      }
      env {
        name  = "GCS_DOCUMENT_BUCKET"
        value = google_storage_bucket.agency_documents.name
      }
      env {
        name  = "CLOUD_SQL_INSTANCE"
        value = google_sql_database_instance.portfolio.connection_name
      }
      env {
        name  = "NEUTRAL_HOSTNAMES"
        value = var.neutral_hostnames
      }
      env {
        name = "DATABASE_URL"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.portfolio["jawn_database_url"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "CLERK_SECRET_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.portfolio["jawn_clerk_secret_key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "CLERK_PUBLISHABLE_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.portfolio["jawn_clerk_publishable_key"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "RATE_LIMIT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.portfolio["jawn_rate_limit_secret"].secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "RESEND_STAFF_INVITE_SENDERS"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.portfolio["jawn_resend_staff_invite_senders"].secret_id
            version = "latest"
          }
        }
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      startup_probe {
        http_get {
          path = "/readyz"
          port = 8080
        }
        initial_delay_seconds = 5
        period_seconds        = 10
        failure_threshold     = 6
      }

      liveness_probe {
        http_get {
          path = "/healthz"
          port = 8080
        }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }

  depends_on = [
    google_project_service.required,
    google_secret_manager_secret_iam_member.runtime_access,
  ]
}

resource "google_cloud_run_v2_job" "jawn_schema_release" {
  count    = contains(var.deploy_apps, "tax_and_benefits_jawn") ? 1 : 0
  name     = "${local.name_prefix}-jawn-schema-release"
  location = var.region
  labels   = local.common_labels

  template {
    template {
      service_account = google_service_account.runtime["jawn_platform"].email

      volumes {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [google_sql_database_instance.portfolio.connection_name]
        }
      }

      containers {
        image   = "${local.image_base}/tax-and-benefits-jawn:${var.image_tag}"
        command = ["node", "scripts/gcp/run-schema-release.mjs"]

        env {
          name  = "APP_ENV"
          value = var.environment
        }
        env {
          name  = "CLOUD_SQL_INSTANCE"
          value = google_sql_database_instance.portfolio.connection_name
        }
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.portfolio["jawn_database_url"].secret_id
              version = "latest"
            }
          }
        }

        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }
    }
  }

  depends_on = [
    google_project_service.required,
    google_secret_manager_secret_iam_member.runtime_access,
  ]
}

resource "google_cloud_run_v2_service" "portfolio_services" {
  for_each = { for key, app in {
    partner_change_reporting = {
      name            = "${local.name_prefix}-partner-change-reporting"
      image           = "${local.image_base}/partner-change-reporting:${var.image_tag}"
      service_account = google_service_account.runtime["partner_reporting"].email
      health_path     = "/healthz"
      db_secret       = "partner_reporting_database_url"
    }
    qc_platform = {
      name            = "${local.name_prefix}-qc-platform"
      image           = "${local.image_base}/qc-platform:${var.image_tag}"
      service_account = google_service_account.runtime["qc_platform"].email
      health_path     = "/healthz"
      db_secret       = "qc_platform_database_url"
    }
    tax_benefits_policy_system = {
      name            = "${local.name_prefix}-tax-benefits-policy-system"
      image           = "${local.image_base}/tax-benefits-policy-system:${var.image_tag}"
      service_account = google_service_account.runtime["policy_system"].email
      health_path     = "/health"
      db_secret       = "policy_system_database_url"
    }
    benefit_and_tax_rules_api = {
      name            = "${local.name_prefix}-benefit-and-tax-rules-api"
      image           = "${local.image_base}/benefit-and-tax-rules-api:${var.image_tag}"
      service_account = google_service_account.runtime["rules_api"].email
      health_path     = "/health"
      db_secret       = null
    }
    vita_tax_preparation = {
      name            = "${local.name_prefix}-vita-tax-preparation"
      image           = "${local.image_base}/vita-tax-preparation:${var.image_tag}"
      service_account = google_service_account.runtime["vita_tax_prep"].email
      health_path     = "/healthz"
      db_secret       = "vita_tax_prep_database_url"
    }
    tax_roundtable_companion_site = {
      name            = "${local.name_prefix}-tax-roundtable-companion-site"
      image           = "${local.image_base}/tax-roundtable-companion-site:${var.image_tag}"
      service_account = google_service_account.runtime["tax_roundtable"].email
      health_path     = "/healthz"
      db_secret       = "tax_roundtable_database_url"
    }
    aps_mailer_api = {
      name            = "${local.name_prefix}-aps-mailer-api"
      image           = "${local.image_base}/aps-mailer-api:${var.image_tag}"
      service_account = google_service_account.runtime["aps_services"].email
      health_path     = "/healthz"
      db_secret       = null
    }
  } : key => app if contains(var.deploy_apps, key) }

  name     = each.value.name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"
  labels   = local.common_labels

  template {
    service_account = each.value.service_account

    dynamic "volumes" {
      for_each = each.value.db_secret != null ? ["cloudsql"] : []
      content {
        name = "cloudsql"
        cloud_sql_instance {
          instances = [google_sql_database_instance.portfolio.connection_name]
        }
      }
    }

    containers {
      image = each.value.image

      ports {
        container_port = 8080
      }

      env {
        name  = "APP_ENV"
        value = var.environment
      }

      dynamic "env" {
        for_each = each.value.db_secret != null ? [each.value.db_secret] : []
        content {
          name  = "CLOUD_SQL_INSTANCE"
          value = google_sql_database_instance.portfolio.connection_name
        }
      }

      dynamic "env" {
        for_each = each.value.db_secret != null ? [each.value.db_secret] : []
        content {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.portfolio[env.value].secret_id
              version = "latest"
            }
          }
        }
      }

      dynamic "volume_mounts" {
        for_each = each.value.db_secret != null ? ["cloudsql"] : []
        content {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
      }

      liveness_probe {
        http_get {
          path = each.value.health_path
          port = 8080
        }
        period_seconds    = 30
        failure_threshold = 3
      }
    }
  }

  depends_on = [
    google_project_service.required,
    google_secret_manager_secret_iam_member.runtime_access,
  ]
}

resource "google_monitoring_uptime_check_config" "jawn_health" {
  count        = contains(var.deploy_apps, "tax_and_benefits_jawn") ? 1 : 0
  display_name = "${local.name_prefix} tax-and-benefits-jawn /readyz"
  timeout      = "10s"
  period       = "60s"

  http_check {
    path         = "/readyz"
    port         = 443
    use_ssl      = true
    validate_ssl = true
  }

  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = replace(google_cloud_run_v2_service.tax_and_benefits_jawn[0].uri, "https://", "")
    }
  }

  depends_on = [google_cloud_run_v2_service.tax_and_benefits_jawn]
}
