# dev: terraform plan -var-file=envs/dev.tfvars (project id from the owner, OWNER_ACTIONS.md)
project     = "spectrum-dev"
environment = "dev"
home_region = "eu-west"

regions = {
  eu-west = "europe-west1"
}
