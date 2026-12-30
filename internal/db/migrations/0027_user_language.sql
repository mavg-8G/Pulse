-- +up
ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'es' CHECK(language IN ('es','en'));
-- +down
ALTER TABLE users DROP COLUMN language;
