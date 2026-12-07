terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
  # State lives in a bucket per environment: terraform init -backend-config=envs/<env>.backend.hcl
  backend "gcs" {}
}
