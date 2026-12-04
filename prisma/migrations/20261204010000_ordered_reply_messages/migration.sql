-- DDL commits independently on both engines. A failed backfill can therefore
-- leave the column present when Prisma retries the migration.
SET @reply_column_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = DATABASE() AND table_name = 'ExactAnswer' AND column_name = 'messages'),
  'DO 0',
  'ALTER TABLE `ExactAnswer` ADD COLUMN `messages` JSON NULL'
);
PREPARE reply_column_statement FROM @reply_column_ddl;
EXECUTE reply_column_statement;
DEALLOCATE PREPARE reply_column_statement;

-- Continuation targets historically delivered content literally, even if they
-- could also be selected by a standalone question. Preserve those answers.
CREATE TEMPORARY TABLE literal_reply_ids (PRIMARY KEY (id)) AS
SELECT DISTINCT target.id FROM ExactAnswer target
JOIN ExactAnswer parent ON JSON_SEARCH(parent.continuations, 'one', target.id,
  NULL, '$.options[*].targetId') IS NOT NULL;

-- JSON_QUOTE protects quotes, newlines and backslashes within each entry.
-- Only the explicit legacy token is unambiguous. Asterisks had no escape
-- convention or metadata and may be formatting or literal customer text.
UPDATE ExactAnswer a LEFT JOIN literal_reply_ids t ON t.id = a.id
SET a.messages = CASE
  WHEN t.id IS NULL AND a.continuations IS NULL AND a.content LIKE '%===SPLIT===%'
    AND a.content NOT LIKE '%***%'
    AND a.content NOT REGEXP '(^|===SPLIT===)[[:space:]]*(===SPLIT===|$)'
  THEN JSON_EXTRACT(CONCAT('[', REPLACE(JSON_QUOTE(a.content), '===SPLIT===', '","'), ']'), '$')
  ELSE JSON_ARRAY(a.content)
END
WHERE a.messages IS NULL;
DROP TEMPORARY TABLE literal_reply_ids;
