# prod: terraform plan -var-file=envs/prod.tfvars (project id from the owner, OWNER_ACTIONS.md)
project     = "spectrum-prod"
environment = "prod"
home_region = "eu-west"

regions = {
  us-east    = "us-east4"
  us-west    = "us-west1"
  eu-west    = "europe-west1"
  eu-central = "europe-west3"
}
