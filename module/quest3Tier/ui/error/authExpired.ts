/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

export class AuthExpiredError extends Error {
  constructor(message = "AUTH_EXPIRED", public loginUrl?: string) {
    super(message);
    this.name = "AuthExpiredError";
  }
}
