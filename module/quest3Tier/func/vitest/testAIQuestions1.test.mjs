/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { describe, test, expect, beforeAll } from "vitest";
import { v4 as uuidv4 } from "uuid";
import { createUser, profileIdLookup } from "./testModule/createUserTest.mjs";
import { createQuestion, checkQuestion, questionIdLookup } from "./testModule/createQuestionTest.mjs";
import { createAnswer } from "./testModule/createAnswerTest.mjs";
import { checkAnswer } from "./testModule/createAnswerTest_B.mjs";
import { createFollowUp } from "./testModule/createFollowUpTest.mjs";
import { checkShareQuestion, checkFollowUpQty } from "./testModule/createFollowUpTest_B.mjs";
import testData from "./testModule/DDT-PersonalAI1.json";

const testCorrelationId = uuidv4();

describe("test question data", () => {
  beforeAll(() => {
    // Runs exactly once before any test in this file begins
    console.log("Pre-test global state configured.");
    // TODO: Add AssertDependencies test to confirm the environment is ready for the test to run.Add
    createUser();
  });

  const dataToUse = {
    users: testData.users,
    questions: testData.questions,
    answers: testData.questions.flatMap(({ answers }) => answers),
    followUpQuestions: testData.questions.flatMap(({ followUpQuestions = [] }) => followUpQuestions),
  };
  const expectedResults = {
    questions: dataToUse.questions.length,
    questionsByUser: Object.fromEntries(
      dataToUse.users.map(({ userId }) => [userId, dataToUse.questions.filter((question) => question.userId === userId).length])
    ),
    answers: dataToUse.answers.length,
    answersPerQuestion: Object.fromEntries(dataToUse.questions.map(({ questionId, answers }) => [questionId, answers.length])),
    followUps: dataToUse.followUpQuestions.length,
  };

  test("test data has the expected result totals", () => {
    expect(expectedResults).toEqual({
      questions: 8,
      questionsByUser: {
        1: 1,
        2: 1,
        3: 1,
        4: 1,
        5: 1,
        6: 1,
        7: 1,
        8: 1,
        9: 0,
        10: 0,
        11: 0,
        12: 0,
        13: 0,
        14: 0,
        15: 0,
        16: 0,
        17: 0,
        18: 0,
        19: 0,
        20: 0,
      },
      answers: 160,
      answersPerQuestion: {
        1: 20,
        2: 20,
        3: 20,
        4: 20,
        5: 20,
        6: 20,
        7: 20,
        8: 20,
      },
      followUps: 7,
    });
  });

  //TODO: use the defined data to call the test modules.
  describe("create questions", () => {
    createQuestion(profileIdLookup);
    checkQuestion(profileIdLookup);
  });

  describe("create answers", () => {
    createAnswer(profileIdLookup, questionIdLookup);
    checkAnswer(profileIdLookup, questionIdLookup);
  });

  describe("create follow-ups", () => {
    createFollowUp(profileIdLookup, questionIdLookup, testCorrelationId);
    checkShareQuestion(profileIdLookup, testCorrelationId);
    checkFollowUpQty(testCorrelationId, profileIdLookup);
  });
});
