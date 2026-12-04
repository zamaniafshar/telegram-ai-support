ALTER TABLE `ExactAnswer` ADD COLUMN `continuations` JSON NULL;
ALTER TABLE `Conversation` ADD COLUMN `pendingQuestion` JSON NULL;
ALTER TABLE `ConversationJob` ADD COLUMN `continuationDelivery` JSON NULL;
