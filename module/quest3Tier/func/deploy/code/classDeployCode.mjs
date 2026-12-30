/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

// classDeployCode.js
import path, { dirname } from "path";
const { resolve } = path;
import { existsSync, rmSync, mkdirSync, unlinkSync } from "fs";
import {
  getFunctionAppPrincipalId,
  setFunctionAppSetting,
  deleteFunctionAppSetting,
  assignRole,
  deployFunctionAppZip,
  createServiceBusQueue,
  setFunctionAppCors,
} from "../../../../../deploy/util/azureCli.cjs";
import { npmInstall, npmPrune, zipDir } from "./cli.cjs";
import { getIdentityName, getAppConfigName } from "../../../../../deploy/util/namingConvention.cjs";
import { execSync } from "child_process";

class classDeployCode {
  constructor({
    envType,
    targetEnv,
    moduleName,
    subscriptionId,
    functionAppName,
    resourceGroupName,
    storageAccountName,
    serviceBusName,
    moduleDir,
    deployFilePath = null,
  }) {
    this.envType = envType;
    this.targetEnv = targetEnv;
    this.moduleName = moduleName;
    this.subscriptionId = subscriptionId;
    this.functionAppName = functionAppName;
    this.resourceGroupName = resourceGroupName;
    this.storageAccountName = storageAccountName;
    this.serviceBusName = serviceBusName;
    this.moduleDir = moduleDir;

    this.deployFilePath = deployFilePath;
    this.distPath = "dist/dist.zip";
    this.outputDir = "out";
    this.excludeList = ["dist/*", ".vscode/*", ".git/*", "local.settings.json", "local.settings.json.template", "deploy/*"];
    this.appSettings = {
      // ServiceBusConnection__fullyQualifiedNamespace: `${this.serviceBusName}.servicebus.windows.net`,
      // ServiceBusConnection__credential: "managedidentity",
      // ServiceBusConnection__clientId: getIdentityClientId({
      //   identityName: getIdentityName(this.targetEnv),
      //   resourceGroupName: this.resourceGroupName,
      // }),
      // JWT_SECRET: getAppConfigValueByKeyLabel({ appConfigName: getAppConfigName(this.targetEnv), key: "jwtSecret", label: this.envType }),
      JWT_SECRET: "bb64c67554381aff324d26669540f591e02e3e993ce85c2d1ed2962e22411634",
    };
    this.deleteAppSettings = ["AzureWebJobsStorage"];

    this.roleAssignments = [
      //   { role: "Storage Blob Data Contributor", scope: this._storageScope() },
      //   { role: "Storage Queue Data Contributor", scope: this._storageScope() },
      //   { role: "Storage Table Data Contributor", scope: this._storageScope() },
      //   { role: "Azure Service Bus Data Sender", scope: this._serviceBusScope() },
      //   { role: "Azure Service Bus Data Receiver", scope: this._serviceBusScope() },
    ];
    this.queueNames = [];
    this.allowedOrigins = [
      // getAppConfigValueByKeyLabel({ appConfigName: getAppConfigName(this.targetEnv), key: "webEndpoint", label: this.envType }).replace(/\/+$/, ""),
    ];
  }

  // _storageScope() {
  //   return `/subscriptions/${this.subscriptionId}/resourceGroups/${this.resourceGroupName}/providers/Microsoft.Storage/storageAccounts/${this.storageAccountName}`;
  // }

  // _serviceBusScope() {
  //   return `/subscriptions/${this.subscriptionId}/resourceGroups/${this.resourceGroupName}/providers/Microsoft.ServiceBus/namespaces/${this.serviceBusName}`;
  // }

  async run() {
    console.log("Starting deployment.");
    console.log("Step 1: Settings Function App Environment.");
    const funcDir = resolve(this.moduleDir, "func");
    const functionAppPrincipalId = getFunctionAppPrincipalId({
      functionAppName: this.functionAppName,
      resourceGroupName: this.resourceGroupName,
    });
    console.log(`Setting environment variables for Function App ${this.functionAppName}.`);
    // Settings Env Var for the Function App
    setFunctionAppSetting({
      functionAppName: this.functionAppName,
      resourceGroupName: this.resourceGroupName,
      appSettings: this.appSettings,
    });
    deleteFunctionAppSetting({
      functionAppName: this.functionAppName,
      resourceGroupName: this.resourceGroupName,
      appSettingKeys: this.deleteAppSettings,
    });
    console.log(`Assigning roles to Function App ${this.functionAppName}.`);
    // Assign roles to the Function App
    this.roleAssignments.forEach(({ assignee = functionAppPrincipalId, role, scope }) => {
      assignRole({ assignee, role, scope });
    });
    if (this.queueNames.length > 0) {
      console.log(`Creating Service Bus Queues.`);
    }
    // Create Service Bus Queues if any
    this.queueNames.forEach((queueName) => {
      createServiceBusQueue({
        resourceGroupName: this.resourceGroupName,
        namespaceName: this.serviceBusName,
        queueName,
      });
    });
    // Set CORS settings
    if (this.allowedOrigins.length > 0) {
      console.log(`Setting CORS for Function App.`);
      setFunctionAppCors({
        functionAppName: this.functionAppName,
        resourceGroupName: this.resourceGroupName,
        allowedOrigins: this.allowedOrigins,
      });
    }
    if (this.deployFilePath) {
      console.log("Step 2-4: Using pre-built deploy zipfile:", this.deployFilePath);
      this.distPath = resolve(this.deployFilePath);
    } else {
      console.log(`Step 2: Creating output via pnpm.`);
      const outputDir = resolve(funcDir, this.outputDir);
      // delete outputDir if it exists
      if (existsSync(outputDir)) {
        console.log(`Deleting existing output directory.`);
        rmSync(outputDir, { recursive: true, force: true });
      }

      execSync(
        `pnpm --filter ${this.moduleName} deploy --legacy --prod ${outputDir} --config.node-linker=hoisted --config.symlink=false --config.package-import-method=copy`,
        { stdio: "inherit", cwd: funcDir }
      );

      console.log("Step 3: Creating dist directory.");
      const distFile = resolve(funcDir, this.distPath);
      // Ensure the directory exists
      mkdirSync(dirname(distFile), { recursive: true });
      // Remove existing dist file if it exists
      if (existsSync(distFile)) {
        console.log(`Deleting existing dist file.`);
        unlinkSync(distFile);
      }
      console.log("Step 4: Zipping output directory.");
      await zipDir(distFile, outputDir, this.excludeList);

      if (existsSync(outputDir)) {
        console.log(`Deleting output directory.`);
        rmSync(outputDir, { recursive: true, force: true });
      }
    }
    console.log("Step 5: Deploying zip file to Azure Function App.");
    if (!existsSync(resolve(funcDir, this.distPath))) {
      throw new Error(`Deploy zip file not found at path: ${this.distPath}`);
    }
    deployFunctionAppZip(
      {
        src: this.distPath,
        functionAppName: this.functionAppName,
        resourceGroupName: this.resourceGroupName,
      },
      { cwd: funcDir }
    );

    console.log("Deployment finished!");
  }
}

export { classDeployCode };
