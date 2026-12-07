variable "project" {
  description = "Cloud project id for this environment."
  type        = string
}

variable "environment" {
  description = "dev, staging or prod."
  type        = string
  validation {
    condition     = contains(["dev", "staging", "prod"], var.environment)
    error_message = "environment must be dev, staging or prod."
  }
}

variable "regions" {
  description = "Game regions: our name => cloud region. Each gets a cluster with Agones."
  type        = map(string)
}

variable "home_region" {
  description = "Our name of the region that also runs the online services."
  type        = string
}

variable "game_machine_type" {
  description = "Node type for game servers (half a core per 32-player match, TDD 6)."
  type        = string
  default     = "c3-standard-4"
}

variable "game_nodes" {
  description = "Game node pool size per region: min and max for the cluster autoscaler."
  type        = object({ min = number, max = number })
  default     = { min = 1, max = 10 }
}
