/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import container from "../../di/diContainer.mjs";

export default new Proxy(
  {},
  {
    get(_target, prop) {
      return container.get("models")[prop];
    },
  }
);
