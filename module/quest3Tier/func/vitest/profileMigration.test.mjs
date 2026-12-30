/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { describe, expect, it, vi } from "vitest";
import { up } from "../deploy/db/migration/20260726000000-link-profile-foreign-keys.mjs";

describe("profile foreign-key migration", () => {
  it("references the unique internal profile ID", async () => {
    const operations = [];
    const transaction = {};
    const queryInterface = {
      sequelize: {
        transaction: vi.fn(async (callback) => callback(transaction)),
        query: vi.fn(async () => {
          operations.push({ type: "backfill" });
        }),
      },
      addConstraint: vi.fn(async (table, options) => {
        operations.push({ type: options.type, table, options });
      }),
    };

    await up(queryInterface);

    expect(operations[0].type).toBe("backfill");
    expect(operations.some(({ type }) => type === "unique")).toBe(false);

    const foreignKeys = operations.filter(({ type }) => type === "foreign key");
    expect(foreignKeys).toHaveLength(11);
    for (const foreignKey of foreignKeys) {
      expect(foreignKey.options.references).toEqual({
        table: "profile",
        field: "internal_id",
      });
      expect(foreignKey.options.transaction).toBe(transaction);
    }
  });
});
