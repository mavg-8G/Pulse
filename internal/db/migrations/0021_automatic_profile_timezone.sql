-- +up
ALTER TABLE users ADD COLUMN timezone_automatic INTEGER NOT NULL DEFAULT 1 CHECK (timezone_automatic IN (0, 1));

UPDATE transactions
SET occurred_timezone = (SELECT timezone FROM users WHERE users.id = transactions.user_id)
WHERE occurred_timezone = '';

-- +down
ALTER TABLE users DROP COLUMN timezone_automatic;
