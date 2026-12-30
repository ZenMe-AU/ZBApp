/**
 * DEMO TEST — proves that route.mjs registers HTTP triggers pointing at
 * followupHandler functions that do not exist / are not exported.
 *
 * route.mjs references:
 *   followupHandler.ShareQuestionById            (line ~76, route "question/{id}/share")
 *   followupHandler.GetSharedQuestionListByUser  (line ~83, route "sharedQuestions")
 *
 * followupHandler.mjs's default export only contains:
 *   { SendFollowUpCmd, ShareQuestionCmd, GetEventByCorrelationId }
 *
 * If these stay undefined, requestHandler(undefined) is registered as the
 * Azure Function handler, and any request to those two routes will fail at
 * invocation time with "fn is not a function" instead of doing its job.
 */
import { describe, expect, it } from "vitest";
import followupHandler from "../handler/followupHandler.mjs";

describe("route.mjs wiring for follow-up endpoints", () => {
  it("followupHandler exports ShareQuestionById for the 'ShareQuestion' route", () => {
    expect(typeof followupHandler.ShareQuestionById).toBe("function");
  });

  it("followupHandler exports GetSharedQuestionListByUser for the 'GetSharedQuestionList' route", () => {
    expect(typeof followupHandler.GetSharedQuestionListByUser).toBe("function");
  });
});
