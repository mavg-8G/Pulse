package store

import (
	"bytes"
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"pulse/internal/clock"
	"pulse/internal/crypto"
	"pulse/internal/db"
)

func TestSharedLeaveAndDeletePreserveHistory(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "leave.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	keys, _ := crypto.NewKeyring(bytes.Repeat([]byte{9}, 32))
	for _, u := range []string{"a", "b"} {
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
	fake.Set(time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC))
	u, err := s.User(ctx, "a")
	if err != nil {
		t.Fatal(err)
	}
	seal, err := keys.Sealer("a", u.DEKEnc)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 3000, Date: "2026-12-01", Category: "food", DescriptionEnc: seal.SealRecord("e", "shared.description", "private description")}); err != nil {
		t.Fatal(err)
	}

	if err = s.DeleteUserPreservingShared(ctx, "a", keys); !errors.Is(err, ErrConflict) {
		t.Fatalf("unclosed participant deletion: %v", err)
	}
	if _, err = s.CloseSharedPeriod(ctx, "g", "a", "2026-12-01", "2026-12-31"); err != nil {
		t.Fatal(err)
	}
	if err = s.LeaveSharedGroup(ctx, "g", "a"); !errors.Is(err, ErrConflict) {
		t.Fatalf("unpaid payment allowed leave: %v", err)
	}
	_, payments, err := s.SharedClosures(ctx, "g", "b")
	if err != nil || len(payments) != 1 {
		t.Fatalf("payments: %v %v", payments, err)
	}
	if err = s.RecordSharedPayment(ctx, "g", "b", payments[0].ID, "cash"); err != nil {
		t.Fatal(err)
	}
	if err = s.LeaveSharedGroup(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("departed member has access: %v", err)
	}
	if err = s.InviteSharedMember(ctx, "g", "b", "a@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.InviteSharedMember(ctx, "g", "b", "a@example.com"); !errors.Is(err, ErrConflict) {
		t.Fatalf("duplicate invite: %v", err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("pending invite granted access: %v", err)
	}
	contributions, _, err := s.SharedSummary(ctx, "g", "b", "2026-12-01", "2026-12-31")
	if err != nil || len(contributions) != 2 || contributions[0].AmountCents != 3000 {
		t.Fatalf("pending invite changed history: %+v %v", contributions, err)
	}
	if err = s.DeclineSharedInvite(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("decline granted access: %v", err)
	}
	if err = s.InviteSharedMember(ctx, "g", "b", "a@example.com"); err != nil {
		t.Fatal(err)
	}
	groups, err := s.SharedGroups(ctx, "a")
	if err != nil || len(groups) != 1 || groups[0].Status != "invited" {
		t.Fatalf("invitation list: %+v %v", groups, err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); err != nil {
		t.Fatalf("rejoined member lacks access: %v", err)
	}
	_, after, err := s.SharedClosures(ctx, "g", "a")
	if err != nil || len(after) != 1 || after[0].ID != payments[0].ID || after[0].PaidAt == nil {
		t.Fatalf("payment history changed: %+v %v", after, err)
	}
	if err = s.LeaveSharedGroup(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteUserPreservingShared(ctx, "a", keys); err != nil {
		t.Fatal(err)
	}
	if _, err = s.User(ctx, "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("account not removed: %v", err)
	}
	var anonymous string
	var cipher []byte
	if err = d.QueryRow(`SELECT created_by,description_enc FROM shared_expenses WHERE id='e'`).Scan(&anonymous, &cipher); err != nil {
		t.Fatal(err)
	}
	if anonymous == "a" || bytes.Contains(cipher, []byte("private description")) {
		t.Fatal("identity or plaintext retained")
	}
	anon, err := s.User(ctx, anonymous)
	if err != nil || anon.DisabledAt == nil {
		t.Fatalf("anonymous user: %v %v", anon, err)
	}
	anonSeal, err := keys.Sealer(anonymous, anon.DEKEnc)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := anonSeal.OpenRecord("e", "shared.description", cipher)
	if err != nil || plain != "private description" {
		t.Fatalf("history: %q %v", plain, err)
	}
	members, err := s.SharedMembers(ctx, "g", "b")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, m := range members {
		if m.UserID == anonymous && m.Email == "" && m.Status == "left" {
			found = true
		}
	}
	if !found {
		t.Fatalf("anonymous member missing: %+v", members)
	}
	next, _, err := keys.RotateBundle()
	if err != nil {
		t.Fatal(err)
	}
	rotatedDEK, err := keys.RewrapDEK(anonymous, anon.DEKEnc, next)
	if err != nil {
		t.Fatal(err)
	}
	rotatedSeal, err := next.Sealer(anonymous, rotatedDEK)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := rotatedSeal.OpenRecord("e", "shared.description", cipher); err != nil || got != "private description" {
		t.Fatalf("history after rotation: %q %v", got, err)
	}
	var owner string
	if err = d.QueryRow(`SELECT created_by FROM shared_groups WHERE id='g'`).Scan(&owner); err != nil || owner != "b" {
		t.Fatalf("owner: %q %v", owner, err)
	}
	var fkCount int
	if err = d.QueryRow(`SELECT COUNT(*) FROM pragma_foreign_key_check`).Scan(&fkCount); err != nil || fkCount != 0 {
		t.Fatalf("foreign key failures: %d %v", fkCount, err)
	}
}

func TestDeleteSharedAccountRollsBackOnInvalidCipher(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "rollback.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	keys, _ := crypto.NewKeyring(bytes.Repeat([]byte{7}, 32))
	for _, u := range []string{"a", "b"} {
		if _, err = d.Exec(`INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at) VALUES(?,?,'x','user',?,'UTC','2026-01-01')`, u, u+"@example.com", keys.NewDEK(u)); err != nil {
			t.Fatal(err)
		}
	}
	fake := clock.NewFake(time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC))
	s := &Store{DB: d, Clock: fake}
	if err = s.CreateSharedGroup(ctx, "a", SharedGroup{ID: "g", Name: "Home", Currency: "USD"}); err != nil {
		t.Fatal(err)
	}
	if err = s.InviteSharedMember(ctx, "g", "a", "b@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "b"); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 12, 31, 12, 0, 0, 0, time.UTC))
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e", GroupID: "g", PayerID: "a", CreatedBy: "a", AmountCents: 100, Date: "2026-12-01", Category: "food", DescriptionEnc: []byte{2, 3}}); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteUserPreservingShared(ctx, "a", keys); !errors.Is(err, ErrConflict) {
		t.Fatalf("unclosed participant deletion: %v", err)
	}
	if _, err = s.CloseSharedPeriod(ctx, "g", "a", "2026-12-01", "2026-12-31"); err != nil {
		t.Fatal(err)
	}
	_, payments, err := s.SharedClosures(ctx, "g", "b")
	if err != nil {
		t.Fatal(err)
	}
	if err = s.RecordSharedPayment(ctx, "g", "b", payments[0].ID, "bank"); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteUserPreservingShared(ctx, "a", keys); !errors.Is(err, crypto.ErrDecrypt) {
		t.Fatalf("deletion of tampered description: %v", err)
	}
	if _, err = s.User(ctx, "a"); err != nil {
		t.Fatal("account removed despite rollback", err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); err != nil {
		t.Fatal("membership removed despite rollback", err)
	}
	var count int
	if err = d.QueryRow(`SELECT COUNT(*) FROM shared_deleted_users`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("anonymous identity survived rollback: %d %v", count, err)
	}
}

func TestDeleteActiveSharedAccountTransfersOwnership(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "active-delete.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	keys, _ := crypto.NewKeyring(bytes.Repeat([]byte{4}, 32))
	for _, u := range []string{"a", "b"} {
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
	if err = s.DeleteUserPreservingShared(ctx, "a", keys); err != nil {
		t.Fatal(err)
	}
	var owner string
	if err = d.QueryRow(`SELECT created_by FROM shared_groups WHERE id='g'`).Scan(&owner); err != nil || owner != "b" {
		t.Fatalf("owner: %q %v", owner, err)
	}
	members, err := s.SharedMembers(ctx, "g", "b")
	if err != nil || len(members) != 2 {
		t.Fatalf("members: %+v %v", members, err)
	}
	users, err := s.ListUsers(ctx)
	if err != nil || len(users) != 1 || users[0].ID != "b" {
		t.Fatalf("anonymous identity exposed as a user: %+v %v", users, err)
	}
}

func TestRejoinKeepsExpensesInHistoricalCohorts(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "rejoin.db"))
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
	fake.Set(time.Date(2026, 1, 10, 12, 0, 0, 0, time.UTC))
	if err = s.LeaveSharedGroup(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	fake.Set(time.Date(2026, 2, 2, 12, 0, 0, 0, time.UTC))
	if err = s.AddSharedExpense(ctx, SharedExpense{ID: "e", GroupID: "g", PayerID: "b", CreatedBy: "b", AmountCents: 100, Date: "2026-02-01", Category: "food", DescriptionEnc: []byte{1}}); err != nil {
		t.Fatal(err)
	}
	if err = s.InviteSharedMember(ctx, "g", "b", "a@example.com"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.SharedMembers(ctx, "g", "a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("access before acceptance: %v", err)
	}
	if err = s.AcceptSharedInvite(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.CloseSharedPeriod(ctx, "g", "b", "2026-02-01", "2026-02-02"); err != nil {
		t.Fatal(err)
	}
	snapshots, err := s.SharedSnapshots(ctx, "g", "a")
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshots) != 2 {
		t.Fatalf("away member included: %+v", snapshots)
	}
	for _, v := range snapshots {
		if v.UserID == "a" {
			t.Fatalf("away member included: %+v", snapshots)
		}
	}
}
func TestDeleteAccountWithPendingReinvitation(t *testing.T) {
	ctx := context.Background()
	d, err := db.Open(filepath.Join(t.TempDir(), "pending-delete.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if err = db.Migrate(ctx, d); err != nil {
		t.Fatal(err)
	}
	keys, _ := crypto.NewKeyring(bytes.Repeat([]byte{6}, 32))
	for _, u := range []string{"a", "b"} {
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
	if err = s.LeaveSharedGroup(ctx, "g", "a"); err != nil {
		t.Fatal(err)
	}
	if err = s.InviteSharedMember(ctx, "g", "b", "a@example.com"); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteUserPreservingShared(ctx, "a", keys); err != nil {
		t.Fatal(err)
	}
	var count int
	if err = d.QueryRow(`SELECT COUNT(*) FROM shared_reinvitations`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("pending invitations: %d %v", count, err)
	}
	if err = d.QueryRow(`SELECT COUNT(*) FROM pragma_foreign_key_check`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("foreign key failures: %d %v", count, err)
	}
}
