/**
 * @license SPDX-FileCopyrightText: © 2025 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

const { execSync } = require("child_process");
const { existsSync, readFileSync, writeFileSync } = require("fs");
const { resolve, dirname } = require("path");
const {
  getResourceGroupName,
  getStorageAccountName,
  getAppConfigName,
  getDbAdminName,
  getLambdaFunctionName,
  getCloudfrontDistributionName,
  getOriginRequestPolicyName,
  getAppRegistrationName,
} = require("../util/namingConvention.cjs");
const { generateNewEnvName, getTargetEnv } = require("../util/envSetup.cjs");
const { getSubscriptionId, getDefaultAzureLocation, isStorageAccountNameAvailable, addMemberToAadGroup } = require("../util/azureCli.cjs");
const minimist = require("minimist");
const currentDirname = __dirname;
const dotenv = require("dotenv");

let cachedSubscriptionId = null;
function getAzureSubscriptionId() {
  if (cachedSubscriptionId) {
    return cachedSubscriptionId;
  }
  try {
    return (cachedSubscriptionId = getSubscriptionId());
  } catch (error) {
    console.error("Failed to get Azure subscription ID. Make sure you are logged in with Azure CLI.");
    process.exit(1);
  }
}

let azureLocation = null;
function getAzureLocation() {
  if (azureLocation) {
    return azureLocation;
  }
  try {
    const tmpazureLocation = getDefaultAzureLocation();
    if (tmpazureLocation && tmpazureLocation.length > 0) {
      return (azureLocation = tmpazureLocation);
    }
  } catch (error) {
    console.error("Failed to get Azure location:", error.message);
  }
  azureLocation = "australiaeast"; // Default fallback location
  console.warn(`Using fallback Azure location: ${azureLocation}`);
  return azureLocation;
}

let TARGET_ENV = null;
function getTargetEnvName(targetDir = currentDirname) {
  if (TARGET_ENV) {
    return TARGET_ENV;
  }
  try {
    // Try to read existing TARGET_ENV from .env file
    TARGET_ENV = getTargetEnv(targetDir);
  } catch (error) {
    const newEnvName = generateNewEnvName();
    const isAvailable = isStorageAccountNameAvailable(newEnvName);
    const envFilePath = resolve(targetDir, ".env");
    console.log("envFilePath:", envFilePath);
    if (isAvailable) {
      TARGET_ENV = newEnvName;
      // writeFileSync(envFilePath, `TARGET_ENV=${TARGET_ENV}\n`, { flag: "w" });

      const envData = {
        TARGET_ENV: newEnvName,
        ENV_TYPE: "dev",
        ENTRY_URL: getApimUrl(newEnvName),
      };
      writeFileSync(
        envFilePath,
        Object.entries(envData)
          .map(([key, value]) => `${key}=${value}`)
          .join("\n"),
        { flag: "w" }
      );
    } else {
      getTargetEnvName(targetDir);
    }
  }
  return TARGET_ENV;
}

function readEnvFile({ targetDir = currentDirname, envFileName = "central.env" }) {
  const filePath = resolve(targetDir, envFileName);
  if (existsSync(filePath)) {
    const content = readFileSync(filePath, "utf8");
    return dotenv.parse(content);
  } else {
    throw new Error(`Environment file not found at path: ${filePath}`);
  }
}

function getApimUrl(targetEnv) {
  return `${targetEnv}-apim.azure-api.net`;
}

function setTfVar(name, value) {
  const envKey = `TF_VAR_${name}`;
  process.env[envKey] = value;

  console.log(`Setting terraform variable ${name} to: ${value}`);
}
/** Activate PIM role "App Configuration Data Owner" for the current user for the current tenant.
 * This activation will usually expire within 8 hours and need to be re-activated every time it's needed.
 */
function activatePimPermissions() {
  try {
    // Get current user id from Azure CLI
    const userId = execSync("az ad signed-in-user show --query id -o tsv", {
      encoding: "utf8",
    }).trim();
    console.log(`az role assignment create --assignee ${userId} --role "App Configuration Data Owner" --scope /subscriptions/${getAzureSubscriptionId()}`);
    execSync(`az role assignment create --assignee ${userId} --role "App Configuration Data Owner" --scope /subscriptions/${getAzureSubscriptionId()}`);
  } catch (error) {
    console.error("Failed to activate PIM role:", error);
    process.exit(1);
  }
}

function terraformApply(autoApprove = false, planfile = "", targets = []) {
  const args = autoApprove ? "-auto-approve" : "";
  const targetArgs = targets.map((t) => `-target="${t}"`).join(" ");
  execSync(`terraform apply ${args} ${targetArgs} ${planfile}`, {
    stdio: "inherit",
    shell: true,
  });
}

function initEnvironment() {
  const autoApprove = process.argv.includes("--auto-approve");
  const args = minimist(process.argv.slice(2));
  const assignDeployer = args.assignDeployer; // The service principal to assign as contributor of the resource group
  // Resolve envDir against the caller's original cwd before switching directories below.
  const envDir = args.envDir ? resolve(process.cwd(), args.envDir) : currentDirname;
  // terraform must run from this script's own directory (where the .tf files live),
  // regardless of which directory the caller invoked `node` from.
  process.chdir(currentDirname);
  // set the environment variables for terraform
  const envType = process.env.TF_VAR_env_type; // environment type: dev/test/prod is prefixed to the environment name
  // get the environment name
  const targetEnv = getTargetEnvName(envDir);
  process.env.TF_VAR_target_env = targetEnv;
  console.log(`Setting TARGET_ENV to: ${process.env.TF_VAR_target_env}`);
  // use the pre-configured subscription
  const subscriptionId = getAzureSubscriptionId();
  process.env.TF_VAR_subscription_id = subscriptionId;
  console.log(`Setting subscription_id to: ${process.env.TF_VAR_subscription_id}`);
  // all resources in the environment will be created in the same azure hosting location
  process.env.TF_VAR_location = getAzureLocation();
  console.log(`Setting location to: ${process.env.TF_VAR_location}`);
  // the resource group name is also the environment name
  const resourceGroupName = getResourceGroupName(envType, targetEnv);
  process.env.TF_VAR_resource_group_name = resourceGroupName;
  console.log(`Setting resource_group_name to: ${process.env.TF_VAR_resource_group_name}`);
  // set the storage account name
  process.env.TF_VAR_storage_account_name = getStorageAccountName(targetEnv);
  console.log(`Setting storage_account_name to: ${process.env.TF_VAR_storage_account_name}`);
  //set the app config name
  const appConfigName = getAppConfigName(targetEnv);
  process.env.TF_VAR_appconfig_name = appConfigName;
  console.log(`Setting appconfig_name to: ${process.env.TF_VAR_appconfig_name}`);
  // use the pre-defined DB Admin Group from entra id, as an administrator group for DB access in the resource group
  const dbAdminGroupName = getDbAdminName(envType);
  process.env.TF_VAR_db_admin_group_name = dbAdminGroupName;
  console.log(`Setting db_admin_group_name to: ${process.env.TF_VAR_db_admin_group_name}`);

  const corpEnv = readEnvFile({ targetDir: envDir, envFileName: "central.env" });
  const corpName = corpEnv.CENTRAL_ENV;
  const corpDns = corpEnv.CENTRAL_DNS;
  if (!corpName || !corpDns) {
    throw new Error("CENTRAL_ENV and CENTRAL_DNS must be defined in central.env");
  }
  setTfVar("corp_resource_group_name", getResourceGroupName("root", corpName));
  setTfVar("login_app_name", getAppRegistrationName(resourceGroupName, "app"));
  setTfVar("dns_name", corpDns);
  setTfVar("cf_rg_name", getCloudfrontDistributionName(targetEnv, envType));
  setTfVar("cf_resource_group_origin_domain", getApimUrl(targetEnv));
  setTfVar("origin_request_policy_name", getOriginRequestPolicyName(corpName, "restricted"));
  setTfVar("origin_response_headers_policy_name", "HSTS-Security-Policy");
  setTfVar("lambda_viewer_request_function_name", getLambdaFunctionName(corpName, "authGuard"));
  setTfVar("lambda_viewer_response_function_name", getLambdaFunctionName(corpName, "rewriteHeader"));

  activatePimPermissions(); // activate PIM role for current user to allow adding app configuration items

  try {
    execSync(`terraform init`, { stdio: "inherit", shell: true });
    console.log("Terraform initialized successfully.");

    // --skipAws applies only the Azure resources defined in main.tf, skipping the
    // AWS-dependent CloudFront/ACM/Lambda resources and AD app registration in app.tf.
    const skipAws = process.argv.includes("--skipAws");
    const targets = skipAws
      ? [
          "azurerm_resource_group.rg",
          "azurerm_app_configuration.appconfig",
          "azurerm_app_configuration_key.env_type",
          "azurerm_app_configuration_key.pg_admin_group",
          "azurerm_storage_account.sa",
          "azurerm_storage_container.tfstatecontainer",
        ]
      : [];
    terraformApply(autoApprove, "", targets);

    // Assign roles (Contributor, App Configuration Data Owner) to deployer service principal if specified
    if (assignDeployer) {
      const spId = execSync(`az ad sp list --display-name "${assignDeployer}" --query "[0].id" -o tsv`, { encoding: "utf8" }).trim();
      console.log(
        `az role assignment create --assignee ${spId} --role "App Configuration Data Owner" --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName}/providers/Microsoft.AppConfiguration/configurationStores/${appConfigName}`
      );
      execSync(
        `az role assignment create --assignee ${spId} --role "App Configuration Data Owner" --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName}/providers/Microsoft.AppConfiguration/configurationStores/${appConfigName}`,
        { stdio: "inherit" }
      );

      console.log(
        `az role assignment create --assignee ${spId} --role "Contributor" --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName}`
      );
      execSync(
        `az role assignment create --assignee ${spId} --role "Contributor" --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName}`,
        { stdio: "inherit" }
      );

      // Get only the role name part from the full resource ID (roleDefinitions/...)
      // Storage Blob Data Contributor
      const BLOB_ROLE_ID_FULL = execSync(`az role definition list --name "Storage Blob Data Contributor" --query "[0].id" -o tsv`, { encoding: "utf8" }).trim();
      const BLOB_ROLE_ID = BLOB_ROLE_ID_FULL.split("roleDefinitions/").pop();
      // Storage Queue Data Contributor
      const QUEUE_ROLE_ID_FULL = execSync(`az role definition list --name "Storage Queue Data Contributor"  --query "[0].id" -o tsv`, {
        encoding: "utf8",
      }).trim();
      const QUEUE_ROLE_ID = QUEUE_ROLE_ID_FULL.split("roleDefinitions/").pop();
      // Storage Table Data Contributor
      const TABLE_ROLE_ID_FULL = execSync(`az role definition list --name "Storage Table Data Contributor"  --query "[0].id" -o tsv`, {
        encoding: "utf8",
      }).trim();
      const TABLE_ROLE_ID = TABLE_ROLE_ID_FULL.split("roleDefinitions/").pop();
      // Azure Service Bus Data Sender
      const SB_SENDER_ROLE_ID_FULL = execSync(`az role definition list --name "Azure Service Bus Data Sender" --query "[0].id" -o tsv`, {
        encoding: "utf8",
      }).trim();
      const SB_SENDER_ROLE_ID = SB_SENDER_ROLE_ID_FULL.split("roleDefinitions/").pop();
      // Azure Service Bus Data Receiver
      const SB_RECEIVER_ROLE_ID_FULL = execSync(`az role definition list --name "Azure Service Bus Data Receiver" --query "[0].id" -o tsv`, {
        encoding: "utf8",
      }).trim();
      const SB_RECEIVER_ROLE_ID = SB_RECEIVER_ROLE_ID_FULL.split("roleDefinitions/").pop();

      console.log(`
      az role assignment create \
              --assignee ${spId} \
              --role "Role Based Access Control Administrator" \
              --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName} \
              --condition "((!(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${BLOB_ROLE_ID}, ${QUEUE_ROLE_ID}, ${TABLE_ROLE_ID}, ${SB_SENDER_ROLE_ID}, ${SB_RECEIVER_ROLE_ID}})) AND ((!(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${BLOB_ROLE_ID}, ${QUEUE_ROLE_ID}, ${TABLE_ROLE_ID}, ${SB_SENDER_ROLE_ID}, ${SB_RECEIVER_ROLE_ID}}))" \
              --condition-version "2.0"`);

      execSync(
        `az role assignment create \
              --assignee ${spId} \
              --role "Role Based Access Control Administrator" \
              --scope /subscriptions/${subscriptionId}/resourceGroups/${resourceGroupName} \
              --condition "((!(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${BLOB_ROLE_ID}, ${QUEUE_ROLE_ID}, ${TABLE_ROLE_ID}, ${SB_SENDER_ROLE_ID}, ${SB_RECEIVER_ROLE_ID}})) AND ((!(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${BLOB_ROLE_ID}, ${QUEUE_ROLE_ID}, ${TABLE_ROLE_ID}, ${SB_SENDER_ROLE_ID}, ${SB_RECEIVER_ROLE_ID}}))" \
              --condition-version "2.0"`,
        { stdio: "inherit" }
      );
    }
  } catch (error) {
    console.error("Terraform command failed:", error);
    process.exit(1);
  }
}

initEnvironment();

module.exports = { initEnvironment };

// note: set the vnet in init env step
