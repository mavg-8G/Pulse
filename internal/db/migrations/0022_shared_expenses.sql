-- +up
CREATE TABLE shared_groups (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 currency TEXT NOT NULL CHECK (currency IN ('EUR','USD')),
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL
);
CREATE TABLE shared_members (
 group_id TEXT NOT NULL REFERENCES shared_groups(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id),
 status TEXT NOT NULL CHECK (status IN ('invited','accepted')),
 PRIMARY KEY (group_id,user_id)
);
CREATE TABLE shared_expenses (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES shared_groups(id),
 payer_id TEXT NOT NULL,
 created_by TEXT NOT NULL,
 amount_cents INTEGER NOT NULL CHECK (amount_cents > 0 AND amount_cents <= 100000000),
 expense_date TEXT NOT NULL,
 category TEXT NOT NULL,
 description_enc BLOB NOT NULL,
 created_at TEXT NOT NULL,
 FOREIGN KEY (group_id,payer_id) REFERENCES shared_members(group_id,user_id),
 FOREIGN KEY (group_id,created_by) REFERENCES shared_members(group_id,user_id)
);
CREATE INDEX shared_expenses_period ON shared_expenses(group_id,expense_date);
CREATE TABLE shared_closures (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES shared_groups(id),
 start_date TEXT NOT NULL,
 end_date TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL,
 CHECK(start_date <= end_date)
);
CREATE INDEX shared_closures_period ON shared_closures(group_id,start_date,end_date);
CREATE TABLE shared_closure_contributions (
 closure_id TEXT NOT NULL REFERENCES shared_closures(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents >= 0),
 PRIMARY KEY(closure_id,user_id)
);
CREATE TABLE shared_payments (
 id TEXT PRIMARY KEY,
 closure_id TEXT NOT NULL REFERENCES shared_closures(id),
 from_user_id TEXT NOT NULL REFERENCES users(id),
 to_user_id TEXT NOT NULL REFERENCES users(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 method TEXT CHECK(method IN ('cash','bank')),
 paid_at TEXT,
 recorded_by TEXT REFERENCES users(id),
 CHECK((method IS NULL AND paid_at IS NULL AND recorded_by IS NULL) OR (method IS NOT NULL AND paid_at IS NOT NULL AND recorded_by IS NOT NULL))
);
-- +down
DROP TABLE shared_payments;
DROP TABLE shared_closure_contributions;
DROP TABLE shared_closures;
DROP TABLE shared_expenses;
DROP TABLE shared_members;
DROP TABLE shared_groups;
