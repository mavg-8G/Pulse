-- +up
ALTER TABLE users ADD COLUMN mail_timezone TEXT NOT NULL DEFAULT '';

-- +down
ALTER TABLE users DROP COLUMN mail_timezone;
