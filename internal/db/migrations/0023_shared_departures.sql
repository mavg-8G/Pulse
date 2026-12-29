-- +up
-- Membership rows remain as historical references; departures revoke access.
CREATE TABLE shared_departures (
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 left_at TEXT NOT NULL,
 PRIMARY KEY(group_id,user_id),
 FOREIGN KEY(group_id,user_id) REFERENCES shared_members(group_id,user_id)
);
CREATE TABLE shared_deleted_users (
 user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
-- +down
CREATE TEMP TABLE shared_down_guard(n INTEGER CHECK(n=0));
INSERT INTO shared_down_guard SELECT (SELECT COUNT(*) FROM shared_departures) + (SELECT COUNT(*) FROM shared_deleted_users);
DROP TABLE shared_down_guard;
DROP TABLE shared_deleted_users;
DROP TABLE shared_departures;
