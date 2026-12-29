package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"pulse/internal/clock"
	"pulse/internal/crypto"
	"pulse/internal/db"
	"pulse/internal/shared"
)

func TestMembershipHistoryCohortsAndDeletion(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "timeline.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	keys, _ := crypto.NewKeyring(bytes.Repeat([]byte{3}, 32))
	for _, u := range []string{"a", "b", "c"} {
		if _, err = d.Exec(`INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at) VALUES(?,?,'x','user',?,'UTC','2026-01-01')`, u, u+"@example.com", keys.NewDEK(u)); err != nil {
			t.Fatal(err)
		}
	}
	fake := clock.NewFake(time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC))
	s := &Store{DB: d, Clock: fake}
	if err = s.CreateSharedGroup(ctx, "a", SharedGroup{ID: "g", Name: "Home", Currency: "EUR"}); err != nil {
		t.Fatal(err)
	}
	if err = s.InviteSharedMember(ctx, "g", "a", "b@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "b"); err != nil {
		t.Fatal(err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "before", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 1, Date: "2025-12-31", Category: "food", DescriptionEnc: []byte{1}}); !errors.Is(err, ErrConflict) {
		t.Fatalf("expense before recorded history: %v", err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "future", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 1, Date: "2026-01-02", Category: "food", DescriptionEnc: []byte{1}}); !errors.Is(err, ErrConflict) {
		t.Fatalf("future expense: %v", err)
	}
	fake.Set(time.Date(2026, 1, 11, 12, 0, 0, 0, time.UTC))
	for _, e := range []SharedExpense{{ID: "e1", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 3000, Date: "2026-01-10", Category: "food", DescriptionEnc: []byte{1}}, {ID: "e2", GroupID: "g", PayerID: "b", CreatedBy: "a", AmountCents: 2000, Date: "2026-01-11", Category: "food", DescriptionEnc: []byte{1}}} {
		if err = s.AddSharedExpense(ctx, e); err != nil {
			t.Fatal(err)
		}
	}
	fake.Set(time.Date(2026, 2, 1, 12, 0, 0, 0, time.UTC))
	if err = s.InviteSharedMember(ctx, "g", "a", "c@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "c"); err != nil {
		t.Fatal(err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "bad", GroupID: "g", PayerID: "c", CreatedBy: "a", AmountCents: 1, Date: "2026-01-10", Category: "food", DescriptionEnc: []byte{1}}); !errors.Is(err, ErrConflict) {
		t.Fatalf("payer before joining: %v", err)
	}
	fake.Set(time.Date(2026, 2, 4, 12, 0, 0, 0, time.UTC))
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e3", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 500, Date: "2026-02-02", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	if err = s.LeaveSharedGroup(ctx, "g", "c"); err != nil {
		t.Fatal(err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e4", GroupID: "g", PayerID: "c", CreatedBy: "a", AmountCents: 300, Date: "2026-02-03", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 2, 10, 12, 0, 0, 0, time.UTC))
	if err = s.InviteSharedMember(ctx, "g", "a", "c@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "c"); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 2, 11, 12, 0, 0, 0, time.UTC))
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e5", GroupID: "g", PayerID: "b", CreatedBy: "a", AmountCents: 100, Date: "2026-02-11", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC))
	cs, ps, err := s.SharedSummary(ctx, "g", "a", "2026-01-01", "2026-02-28")
	if err != nil {
		t.Fatal(err)
	}
	wantCS := []shared.Contribution{{UserID: "a", AmountCents: 3500}, {UserID: "b", AmountCents: 2100}, {UserID: "c", AmountCents: 300}}
	wantPS := []shared.Payment{{FromUserID: "b", ToUserID: "a", AmountCents: 1400}, {FromUserID: "c", ToUserID: "a", AmountCents: 200}}
	if !reflect.DeepEqual(cs, wantCS) || !reflect.DeepEqual(ps, wantPS) {
		t.Fatalf("summary: %+v %+v", cs, ps)
	}
	cohorts, err := s.SharedCohorts(ctx, "g", "a", "2026-01-01", "2026-02-28")
	if err != nil || len(cohorts) != 2 {
		t.Fatalf("cohorts: %+v %v", cohorts, err)
	}
	changed := append([]shared.Cohort(nil), cohorts...)
	changed[0].Members = append([]string(nil), changed[0].Members...)
	changed[0].Members[0] = "wrong"
	if _, err = s.CloseSharedPeriodPreviewChecked(ctx, "g", "a", "2026-01-01", "2026-02-28", cs, ps, changed); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale cohort preview accepted: %v", err)
	}
	if _, err = s.CloseSharedPeriodPreviewChecked(ctx, "g", "a", "2026-01-01", "2026-02-28", cs, ps, cohorts); err != nil {
		t.Fatal(err)
	}
	saved, err := s.SharedCohorts(ctx, "g", "a", "2026-01-01", "2026-02-28")
	if err != nil || !reflect.DeepEqual(saved, cohorts) {
		t.Fatalf("saved cohorts: %+v %v", saved, err)
	}
	_, recorded, err := s.SharedClosures(ctx, "g", "a")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range recorded {
		if p.FromUserID == "c" {
			if err = s.RecordSharedPayment(ctx, "g", "c", p.ID, "cash"); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err = s.LeaveSharedGroup(ctx, "g", "c"); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteUserPreservingShared(ctx, "c", keys); err != nil {
		t.Fatal(err)
	}
	var anonymous string
	if err = d.QueryRow(`SELECT user_id FROM shared_deleted_users`).Scan(&anonymous); err != nil {
		t.Fatal(err)
	}
	saved, err = s.SharedCohorts(ctx, "g", "a", "2026-01-01", "2026-02-28")
	if err != nil || len(saved) != 2 {
		t.Fatalf("history after deletion: %+v %v", saved, err)
	}
	found := false
	for _, cohort := range saved {
		for _, c := range cohort.Contributions {
			if c.UserID == "c" {
				t.Fatal("old identity retained")
			}
			if c.UserID == anonymous && c.AmountCents == 300 {
				found = true
			}
		}
	}
	if !found {
		t.Fatalf("anonymous contribution missing: %+v", saved)
	}

}

func TestMembershipMigrationPreservesLegacyClosures(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "legacy.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	if err = db.MigrateDown(ctx, d, 24); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{"a", "b"} {
		if _, err = d.Exec(`INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at) VALUES(?,?,'x','user',x'01','UTC','2026-01-01')`, u, u+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	for _, q := range []string{
		`INSERT INTO shared_groups(id,name,currency,created_by,created_at) VALUES('g','Home','EUR','a','2026-01-02T00:00:00Z')`,
		`INSERT INTO shared_members(group_id,user_id,status) VALUES('g','a','accepted'),('g','b','accepted')`,
		`INSERT INTO shared_departures(group_id,user_id,left_at) VALUES('g','b','2026-03-05T00:00:00Z')`,
		`INSERT INTO shared_closures(id,group_id,start_date,end_date,created_by,created_at) VALUES('c','g','2026-02-01','2026-02-28','a','2026-03-01T00:00:00Z')`,
		`INSERT INTO shared_closure_contributions(closure_id,user_id,amount_cents) VALUES('c','a',3000),('c','b',2000)`,
		`INSERT INTO shared_payments(id,closure_id,from_user_id,to_user_id,amount_cents) VALUES('p','c','b','a',1000)`,
	} {
		if _, err = d.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = d.Exec(`INSERT INTO shared_expenses(id,group_id,payer_id,created_by,amount_cents,expense_date,category,description_enc,created_at) VALUES('old','g','a','a',100,'2025-12-01','food',x'01','2026-01-03T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	var start string
	var end sql.NullString
	if err = d.QueryRow(`SELECT start_date,end_date FROM shared_membership_periods WHERE group_id='g' AND user_id='b'`).Scan(&start, &end); err != nil {
		t.Fatal(err)
	}
	if start != "2026-01-02" || !end.Valid || end.String != "2026-03-05" {
		t.Fatalf("legacy dates: %s %v", start, end)
	}
	s := &Store{DB: d, Clock: clock.Real{}}
	cs, ps, err := s.SharedSummary(ctx, "g", "a", "2026-02-01", "2026-02-28")
	if err != nil || len(cs) != 2 || len(ps) != 1 || ps[0].AmountCents != 1000 {
		t.Fatalf("legacy closure changed: %+v %+v %v", cs, ps, err)
	}
	if _, _, err = s.SharedSummary(ctx, "g", "a", "2025-12-01", "2025-12-31"); !errors.Is(err, ErrConflict) {
		t.Fatalf("pre-history expense was silently assigned: %v", err)
	}
	cohorts, err := s.SharedCohorts(ctx, "g", "a", "2026-02-01", "2026-02-28")
	if err != nil || len(cohorts) != 0 {
		t.Fatalf("legacy cohort fabricated: %+v %v", cohorts, err)
	}
}

func TestOwnerCanRecordPaymentsForDepartedMembers(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "departed-payments.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{"a", "b", "c"} {
		if _, err = d.Exec(`INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at) VALUES(?,?,'x','user',x'01','UTC','2026-01-01')`, u, u+"@example.com"); err != nil {
			t.Fatal(err)
		}
	}
	fake := clock.NewFake(time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC))
	s := &Store{DB: d, Clock: fake}
	if err = s.CreateSharedGroup(ctx, "a", SharedGroup{ID: "g", Name: "Home", Currency: "EUR"}); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{"b", "c"} {
		if err = s.InviteSharedMember(ctx, "g", "a", u+"@example.com"); err != nil {
			t.Fatal(err)
		}
		if err = s.AcceptSharedInvite(ctx, "g", u); err != nil {
			t.Fatal(err)
		}
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 3000, Date: "2026-01-01", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 1, 2, 12, 0, 0, 0, time.UTC))
	if err = s.LeaveSharedGroup(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 1, 3, 12, 0, 0, 0, time.UTC))
	if err = s.LeaveSharedGroup(ctx, "g", "b"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CloseSharedPeriod(ctx, "g", "c", "2026-01-01", "2026-01-01"); err != nil {
		t.Fatal(err)
	}
	_, payments, err := s.SharedClosures(ctx, "g", "c")
	if err != nil || len(payments) != 2 {
		t.Fatalf("payments: %+v %v", payments, err)
	}
	if err = s.LeaveSharedGroup(ctx, "g", "c"); !errors.Is(err, ErrConflict) {
		t.Fatalf("last member left with unsettled payments: %v", err)
	}
	for _, p := range payments {
		if err = s.RecordSharedPayment(ctx, "g", "c", p.ID, "cash"); err != nil {
			t.Fatal(err)
		}
	}
	if err = s.LeaveSharedGroup(ctx, "g", "c"); err != nil {
		t.Fatal(err)
	}
}
