ALTER TABLE `ExactAnswer` ADD COLUMN `messages` JSON NULL;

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
  THEN CAST(CONCAT('[', REPLACE(JSON_QUOTE(a.content), '===SPLIT===', '","'), ']') AS JSON)
  ELSE JSON_ARRAY(a.content)
END;
DROP TEMPORARY TABLE literal_reply_ids;
