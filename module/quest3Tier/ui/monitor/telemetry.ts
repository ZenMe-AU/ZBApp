/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

let operationId: string | undefined;

export function setOperationId(value?: string) {
  operationId = value || crypto.randomUUID().replace(/-/g, "");
  return operationId;
}

export function getOperationId() {
  return operationId;
}

export function logEvent(eventName: string, properties?: Record<string, unknown>) {
  console.info(eventName, properties);
}
