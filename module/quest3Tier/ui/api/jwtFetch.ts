/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { AuthExpiredError } from "../error/authExpired";
import { getOperationId } from "../monitor/telemetry";

export async function jwtFetch(url: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  headers.set("X-Correlation-Id", getOperationId() ?? "");

  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  const token = localStorage.getItem("appToken");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("X-Auth-Token", `Bearer ${token}`);
  }

  const response = await fetch(url, { ...options, headers, credentials: options.credentials ?? "include" });
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => ({}));
    throw new AuthExpiredError(body.message, body.loginUrl);
  }
  return response;
}
