-- +up
-- Pending invitations for former members do not change their historical membership
-- or restore their access until accepted.
CREATE TABLE shared_reinvitations (
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 PRIMARY KEY(group_id,user_id),
 FOREIGN KEY(group_id,user_id) REFERENCES shared_departures(group_id,user_id) ON DELETE CASCADE
);
-- +down
CREATE TEMP TABLE shared_reinvite_down_guard(n INTEGER CHECK(n=0));
INSERT INTO shared_reinvite_down_guard SELECT COUNT(*) FROM shared_reinvitations;
DROP TABLE shared_reinvite_down_guard;
DROP TABLE shared_reinvitations;
