-- +up
CREATE TABLE shared_expense_changes (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES shared_groups(id),
 expense_id TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES users(id),
 action TEXT NOT NULL CHECK(action IN ('edited','deleted')),
 changed_fields TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX shared_expense_changes_group ON shared_expense_changes(group_id,created_at,id);
CREATE TABLE shared_alert_preferences (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 invitations INTEGER NOT NULL DEFAULT 1,
 expenses INTEGER NOT NULL DEFAULT 1,
 closures INTEGER NOT NULL DEFAULT 1,
 payments INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE shared_alerts (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES shared_groups(id),
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('invitation','expense','closure','payment')),
 created_at TEXT NOT NULL,
 read_at TEXT
);
CREATE INDEX shared_alerts_user ON shared_alerts(user_id,created_at);
-- +down
DROP TABLE shared_alerts;
DROP TABLE shared_alert_preferences;
DROP TABLE shared_expense_changes;
