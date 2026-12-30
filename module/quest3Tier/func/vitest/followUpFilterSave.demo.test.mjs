/**
 * DEMO TEST — proves the isSave / save field-name mismatch actually breaks
 * follow-up filter persistence.
 *
 * sendFollowUpCmdSchema.mjs requires the client to send `isSave` (boolean).
 * followupHandler.mjs's insertFollowUpFilter() checks `cmdData.save` instead.
 * Since the schema never puts a `save` key on the body, that condition is
 * always falsy, so FollowUpFilter.bulkCreate is never called — the "save
 * this filter" feature silently does nothing, even when the client asks
 * for it via a schema-valid request.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import followupHandler from "../handler/followupHandler.mjs";

const { createCmd, bulkCreateFilter, bulkCreateShare, updateCmd, query } = vi.hoisted(() => ({
  createCmd: vi.fn(),
  bulkCreateFilter: vi.fn(),
  bulkCreateShare: vi.fn(),
  updateCmd: vi.fn(),
  query: vi.fn(),
}));

vi.mock("../repository/model/index.mjs", () => ({
  default: {
    FollowUpCmd: { create: createCmd, update: updateCmd },
    FollowUpFilter: { bulkCreate: bulkCreateFilter },
    QuestionShare: { bulkCreate: bulkCreateShare },
    QuestionAnswer: {
      sequelize: { query, QueryTypes: { SELECT: "SELECT" } },
    },
  },
}));

describe("SendFollowUpCmd - isSave persistence", () => {
  beforeEach(() => {
    createCmd.mockReset().mockResolvedValue({ id: "cmd-1" });
    bulkCreateFilter.mockReset().mockResolvedValue([]);
    bulkCreateShare.mockReset().mockResolvedValue([]);
    updateCmd.mockReset().mockResolvedValue([1]);
    query.mockReset().mockResolvedValue([]);
  });

  it("persists the follow-up filter when the client asks to save it (isSave: true)", async () => {
    const request = {
      correlationId: "11111111-1111-1111-1111-111111111111",
      userData: { profileId: "22222222-2222-2222-2222-222222222222" },
      clientParams: {
        isSave: true,
        newQuestionId: "33333333-3333-3333-3333-333333333333",
        question: [{ questionId: "44444444-4444-4444-4444-444444444444", option: ["A"] }],
      },
    };

    await followupHandler.SendFollowUpCmd(request, {});

    expect(bulkCreateFilter).toHaveBeenCalled();
  });
});
