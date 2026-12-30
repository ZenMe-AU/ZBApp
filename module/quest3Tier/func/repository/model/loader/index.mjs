/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import { DataTypes } from "sequelize";
import DB_TYPE from "../../../enum/dbType.mjs";
import defineFollowUpCmd from "../FollowUpCmd.mjs";
import defineFollowUpEvent from "../FollowUpEvent.mjs";
import defineFollowUpFilter from "../FollowUpFilter.mjs";
import defineProfile from "../Profile.mjs";
import defineQuestion from "../Question.mjs";
import defineQuestionAction from "../QuestionAction.mjs";
import defineQuestionAnswer from "../QuestionAnswer.mjs";
import defineQuestionLog from "../QuestionLog.mjs";
import defineQuestionShare from "../QuestionShare.mjs";
import defineQuestionShareCmd from "../QuestionShareCmd.mjs";
import defineQuestionShareEvent from "../QuestionShareEvent.mjs";
import registerModelHooks from "./registerModelHooks.mjs";

const modelDefiners = [
  defineFollowUpCmd,
  defineFollowUpEvent,
  defineFollowUpFilter,
  defineProfile,
  defineQuestion,
  defineQuestionAction,
  defineQuestionAnswer,
  defineQuestionLog,
  defineQuestionShare,
  defineQuestionShareCmd,
  defineQuestionShareEvent,
];

function loadSequelizeModels(db) {
  const models = {};

  for (const defineModel of modelDefiners) {
    const model = defineModel(db, DataTypes);
    models[model.name] = model;
  }

  for (const model of Object.values(models)) {
    model.associate?.(models);
  }

  registerModelHooks(models);
  return models;
}

function createModelsLoader(type, db) {
  switch (type) {
    case DB_TYPE.POSTGRES:
      return loadSequelizeModels(db);
    default:
      throw new Error(`Unknown Model Loader type: ${type}`);
  }
}

export { createModelsLoader };
