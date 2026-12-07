terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "name" { type = string }
variable "location" { type = string }
variable "game_machine_type" { type = string }
variable "game_nodes" { type = object({ min = number, max = number }) }

resource "google_container_cluster" "this" {
  name     = var.name
  location = var.location
  # Node pools are managed below; Agones needs Standard mode (host ports for game servers).
  remove_default_node_pool = true
  initial_node_count       = 1
  release_channel {
    channel = "REGULAR"
  }
}

# System pool: Agones controllers, the allocator, the services in the home region.
resource "google_container_node_pool" "system" {
  name     = "system"
  cluster  = google_container_cluster.this.id
  location = var.location
  autoscaling {
    min_node_count = 1
    max_node_count = 3
  }
  node_config {
    machine_type = "e2-standard-2"
    labels       = { "agones.dev/agones-system" = "true" }
    taint {
      key    = "agones.dev/agones-system"
      value  = "true"
      effect = "NO_EXECUTE"
    }
  }
}

# Game pool: match servers only.
resource "google_container_node_pool" "game" {
  name     = "game"
  cluster  = google_container_cluster.this.id
  location = var.location
  autoscaling {
    min_node_count = var.game_nodes.min
    max_node_count = var.game_nodes.max
  }
  node_config {
    machine_type = var.game_machine_type
    tags         = ["spectrum-game"]
  }
}

# Agones gives game servers ports 7000-8000 on the node (WebSocket over TCP).
resource "google_compute_firewall" "game" {
  name    = "${var.name}-game"
  network = google_container_cluster.this.network
  allow {
    protocol = "tcp"
    ports    = ["7000-8000"]
  }
  source_ranges = ["0.0.0.0/0"]
  target_tags   = ["spectrum-game"]
}

output "name" {
  value = google_container_cluster.this.name
}

output "endpoint" {
  value = google_container_cluster.this.endpoint
}
