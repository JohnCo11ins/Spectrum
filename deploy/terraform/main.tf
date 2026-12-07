# Spectrum hosting (TDD 6): one GKE cluster per game region; the home region also runs the online
# services. Terraform makes the clusters; the release pipeline then installs Agones
# (deploy/install-agones.sh) and applies deploy/k8s.

provider "google" {
  project = var.project
}

module "region" {
  source   = "./modules/region"
  for_each = var.regions

  name              = "spectrum-${var.environment}-${each.key}"
  location          = each.value
  game_machine_type = var.game_machine_type
  game_nodes        = var.game_nodes
}

output "clusters" {
  description = "Cluster endpoint per region (for the release pipeline's kubeconfig)."
  value       = { for k, m in module.region : k => m.endpoint }
  sensitive   = true
}

output "home_cluster" {
  value = module.region[var.home_region].name
}
