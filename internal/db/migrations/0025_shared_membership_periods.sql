-- +up
-- Membership dates use the shared ledger's UTC calendar. Earlier memberships
-- were not recorded; existing accepted members are assumed to have belonged
-- from the group's creation date, as agreed for migration.
CREATE TABLE shared_membership_periods (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 start_date TEXT NOT NULL,
 end_date TEXT,
 CHECK(end_date IS NULL OR end_date >= start_date),
 FOREIGN KEY(group_id,user_id) REFERENCES shared_members(group_id,user_id)
);
CREATE INDEX shared_membership_periods_group ON shared_membership_periods(group_id,user_id,start_date);
CREATE UNIQUE INDEX shared_membership_one_open ON shared_membership_periods(group_id,user_id) WHERE end_date IS NULL;
INSERT INTO shared_membership_periods(id,group_id,user_id,start_date,end_date)
 SELECT lower(hex(randomblob(16))),m.group_id,m.user_id,substr(g.created_at,1,10),
        CASE WHEN d.left_at IS NULL THEN NULL ELSE substr(d.left_at,1,10) END
 FROM shared_members m JOIN shared_groups g ON g.id=m.group_id
 LEFT JOIN shared_departures d ON d.group_id=m.group_id AND d.user_id=m.user_id
 WHERE m.status='accepted';
-- Each new closure retains the cohort breakdown, including zero contributors.
CREATE TABLE shared_closure_cohorts (
 closure_id TEXT NOT NULL REFERENCES shared_closures(id),
 cohort_order INTEGER NOT NULL,
 PRIMARY KEY(closure_id,cohort_order)
);
CREATE TABLE shared_cohort_contributions (
 closure_id TEXT NOT NULL,
 cohort_order INTEGER NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
 PRIMARY KEY(closure_id,cohort_order,user_id),
 FOREIGN KEY(closure_id,cohort_order) REFERENCES shared_closure_cohorts(closure_id,cohort_order)
);
CREATE TABLE shared_cohort_payments (
 closure_id TEXT NOT NULL,
 cohort_order INTEGER NOT NULL,
 from_user_id TEXT NOT NULL REFERENCES users(id),
 to_user_id TEXT NOT NULL REFERENCES users(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 PRIMARY KEY(closure_id,cohort_order,from_user_id,to_user_id),
 FOREIGN KEY(closure_id,cohort_order) REFERENCES shared_closure_cohorts(closure_id,cohort_order)
);
-- +down
-- This migration begins recording membership history that older code cannot preserve.
CREATE TEMP TABLE shared_period_down_guard(n INTEGER CHECK(n=0));
INSERT INTO shared_period_down_guard SELECT COUNT(*) FROM shared_membership_periods;
DROP TABLE shared_period_down_guard;
DROP TABLE shared_cohort_payments;
DROP TABLE shared_cohort_contributions;
DROP TABLE shared_closure_cohorts;
DROP TABLE shared_membership_periods;
