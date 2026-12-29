package store

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"pulse/internal/clock"
	"pulse/internal/db"
)

func TestSharedClosureWorkflow(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "shared.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	for _, u := range []string{"a", "b", "outsider"} {
		if _, err = d.Exec(`INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at) VALUES(?,?, 'x','user',x'01','UTC','2026-01-01')`, u, u+"@example.com"); err != nil {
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
	if _, err = s.SharedMembers(ctx, "g", "b"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("invited access: %v", err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "b"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SharedMembers(ctx, "g", "outsider"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("outsider access: %v", err)
	}
	fake.Set(time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC))
	for _, e := range []SharedExpense{{ID: "e1", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 3000, Date: "2026-12-01", Category: "food", DescriptionEnc: []byte{1}}, {ID: "e2", GroupID: "g", PayerID: "b", CreatedBy: "b", AmountCents: 2000, Date: "2026-12-02", Category: "food", DescriptionEnc: []byte{1}}} {
		if err = s.AddSharedExpense(ctx, e); err != nil {
			t.Fatal(err)
		}
	}
	preview, payments, err := s.SharedSummary(ctx, "g", "a", "2026-12-01", "2026-12-31")
	if err != nil || len(payments) != 1 || payments[0].AmountCents != 1000 {
		t.Fatalf("summary: %+v %v", payments, err)
	}
	if err = s.InviteSharedMember(ctx, "g", "a", "outsider@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "outsider"); err != nil {
		t.Fatal(err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "more", GroupID: "g", PayerID: "b", CreatedBy: "b", AmountCents: 1, Date: "2026-12-04", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CloseSharedPeriodChecked(ctx, "g", "a", "2026-12-01", "2026-12-31", preview); !errors.Is(err, ErrConflict) {
		t.Fatalf("stale preview accepted: %v", err)
	}
	preview, _, err = s.SharedSummary(ctx, "g", "a", "2026-12-01", "2026-12-31")
	if err != nil {
		t.Fatal(err)
	}
	id, err := s.CloseSharedPeriodChecked(ctx, "g", "a", "2026-12-01", "2026-12-31", preview)

	if err != nil {
		t.Fatal(err)
	}
	cs, _, err := s.SharedSummary(ctx, "g", "a", "2026-12-01", "2026-12-31")
	if err != nil || len(cs) != 2 {
		t.Fatalf("new member altered closed history: %+v %v", cs, err)
	}
	if _, _, err = s.SharedSummary(ctx, "g", "a", "2026-12-15", "2027-01-15"); !errors.Is(err, ErrConflict) {
		t.Fatalf("partial closed period summary: %v", err)
	}
	if _, err = s.CloseSharedPeriod(ctx, "g", "b", "2026-12-31", "2027-01-01"); !errors.Is(err, ErrConflict) {
		t.Fatalf("overlap: %v", err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e3", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 1, Date: "2026-12-03", Category: "food", DescriptionEnc: []byte{1}}); !errors.Is(err, ErrConflict) {
		t.Fatalf("closed expense: %v", err)
	}
	closures, recorded, err := s.SharedClosures(ctx, "g", "b")
	if err != nil || len(closures) != 1 || closures[0].ID != id || len(recorded) != 1 {
		t.Fatalf("closures: %+v %+v %v", closures, recorded, err)
	}
	if err = s.RecordSharedPayment(ctx, "g", "b", recorded[0].ID, "cash"); err != nil {
		t.Fatal(err)
	}
	if err = s.RecordSharedPayment(ctx, "g", "b", recorded[0].ID, "cash"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("duplicate payment: %v", err)
	}
}
