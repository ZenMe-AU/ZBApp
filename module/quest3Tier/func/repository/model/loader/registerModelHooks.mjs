/**
 * @license SPDX-FileCopyrightText: © 2026 Zenme Pty Ltd <info@zenme.com.au>
 * @license SPDX-License-Identifier: MIT
 */

import fastJsonPatch from "fast-json-patch";

export default function registerModelHooks(models) {
  const { FollowUpCmd, FollowUpEvent, Question, QuestionAction, QuestionLog, QuestionShareCmd, QuestionShareEvent } = models;

  Question.addHook("afterSave", async (instance, options) => {
    if (instance.changed("eventId")) return;

    const isCreate = instance._options.isNewRecord;
    const log = await QuestionLog.create(
      {
        questionId: instance.id,
        profileId: instance.profileId,
        actionData: instance.dataValues,
        action: isCreate ? "create" : "update",
        originalData: isCreate ? null : instance._previousDataValues,
        lastEventId: isCreate ? null : instance._previousDataValues.eventId,
      },
      {
        transaction: options.transaction,
      }
    );
    await instance.update({ eventId: log.id }, { transaction: options.transaction });
  });

  QuestionAction.addHook("afterSave", async (instance) => {
    try {
      const { questionId, action } = instance;
      const question = await Question.findByPk(questionId);
      if (!question) {
        console.error(`Question with ID ${questionId} not found.`);
        return;
      }

      const updatedData = fastJsonPatch.applyPatch(question.toJSON(), action).newDocument;
      await question.update({
        title: updatedData.title ?? null,
        questionText: updatedData.questionText ?? null,
        option: updatedData.option ?? null,
      });
      console.log(`Question with ID ${questionId} updated successfully.`);
    } catch (error) {
      console.error("Error processing afterSave hook:", error);
    }
  });

  QuestionShareCmd.addHook("afterUpdate", async (instance, options) => {
    try {
      if (instance.previousStatus !== 1 && instance.status === 1) {
        await QuestionShareEvent.create(
          {
            questionShareId: instance.id,
            correlationId: instance.correlationId,
            action: "create",
            senderProfileId: instance.senderProfileId,
            actionData: instance.dataValues,
            originalData: null,
          },
          {
            transaction: options.transaction,
          }
        );
      }
    } catch (error) {
      console.error("Error processing afterUpdate hook:", error);
    }
  });

  FollowUpCmd.addHook("afterUpdate", async (instance, options) => {
    try {
      if (instance.previousStatus !== 1 && instance.status === 1) {
        await FollowUpEvent.create(
          {
            followUpId: instance.id,
            correlationId: instance.correlationId,
            action: "create",
            senderProfileId: instance.senderProfileId,
            actionData: instance.dataValues,
            originalData: null,
          },
          {
            transaction: options.transaction,
          }
        );
      }
    } catch (error) {
      console.error("Error processing afterUpdate hook:", error);
    }
  });
}
