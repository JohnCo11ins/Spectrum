# staging: terraform plan -var-file=envs/staging.tfvars (project id from the owner, OWNER_ACTIONS.md)
project     = "spectrum-staging"
environment = "staging"
home_region = "eu-west"

regions = {
  us-east = "us-east4"
  eu-west = "europe-west1"
}
