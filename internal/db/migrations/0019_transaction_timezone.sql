-- +up
ALTER TABLE transactions ADD COLUMN occurred_timezone TEXT NOT NULL DEFAULT '';

-- La zona del perfil era la que se usaba para mostrar estos movimientos.
UPDATE transactions
SET occurred_timezone = (SELECT timezone FROM users WHERE users.id = transactions.user_id);

-- +down
ALTER TABLE transactions DROP COLUMN occurred_timezone;
