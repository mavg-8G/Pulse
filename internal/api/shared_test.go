package api_test

import (
	"strings"
	"testing"
	"time"
)

func TestSharedExpensesWorkflow(t *testing.T) {
	e := newEnv(t)
	e.clock.Set(time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC))
	a := e.signup("shared-a@example.com")
	b := e.signup("shared-b@example.com")
	outsider := e.signup("shared-c@example.com")
	aid := a.must(200, "GET", "/api/me", nil).str("id")
	bid := b.must(200, "GET", "/api/me", nil).str("id")
	group := a.must(201, "POST", "/api/shared", map[string]any{"name": "Home", "currency": "EUR"}).str("id")
	path := "/api/shared/" + group
	a.must(204, "POST", path+"/invite", map[string]any{"email": "shared-b@example.com"})
	b.must(404, "GET", path+"/members", nil)
	outsider.must(404, "GET", path+"/members", nil)
	b.must(204, "POST", path+"/accept", nil)
	e.clock.Set(time.Date(2026, 12, 1, 13, 0, 0, 0, time.UTC))
	a.must(201, "POST", path+"/expenses", map[string]any{"payer_id": aid, "amount_cents": 3000, "date": "2026-12-01", "category": "Food", "description": "Secret groceries"})
	b.must(201, "POST", path+"/expenses", map[string]any{"payer_id": bid, "amount_cents": 2000, "date": "2026-12-01", "category": "Food", "description": "Market"})
	var stored []byte
	if err := e.st.DB.QueryRow(`SELECT description_enc FROM shared_expenses WHERE payer_id=?`, aid).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(stored), "Secret groceries") {
		t.Fatal("description stored in plaintext")
	}
	if personal := a.must(200, "GET", "/api/transactions", nil); personal.Body["total"] != float64(0) {
		t.Fatalf("shared expenses affected personal transactions: %s", personal.Raw)
	}
	q := "?start=2026-12-01&end=2026-12-01"
	if result := b.must(200, "GET", path+"/expenses"+q, nil); !strings.Contains(result.Raw, "Secret groceries") {
		t.Fatalf("missing decrypted expense: %s", result.Raw)
	}
	result := a.must(200, "GET", path+"/summary"+q, nil)
	if !strings.Contains(result.Raw, `"amount_cents":1000`) {
		t.Fatalf("difference: %s", result.Raw)
	}
	a.must(400, "POST", path+"/closures", map[string]any{"start": "2026-12-01", "end": "2026-12-01"})
	a.must(409, "POST", path+"/closures", map[string]any{"start": "2026-12-01", "end": "2026-12-01", "expected": []any{}, "expected_payments": []any{}, "expected_cohorts": []any{}})
	a.must(201, "POST", path+"/closures", map[string]any{"start": "2026-12-01", "end": "2026-12-01", "expected": result.Body["contributions"], "expected_payments": result.Body["payments"], "expected_cohorts": result.Body["cohorts"]})
	a.must(409, "POST", path+"/leave", nil)
	b.must(409, "POST", path+"/closures", map[string]any{"start": "2026-12-01", "end": "2026-12-01", "expected": result.Body["contributions"], "expected_payments": result.Body["payments"], "expected_cohorts": result.Body["cohorts"]})
	a.must(409, "POST", path+"/expenses", map[string]any{"payer_id": aid, "amount_cents": 1, "date": "2026-12-01", "category": "Food", "description": "Closed"})
	closures := b.must(200, "GET", path+"/closures", nil)
	payments := closures.Body["payments"].([]any)
	payment := payments[0].(map[string]any)["id"].(string)
	outsider.must(404, "POST", path+"/payments/"+payment, map[string]any{"method": "cash"})
	b.must(204, "POST", path+"/payments/"+payment, map[string]any{"method": "bank"})
	if r := b.must(200, "GET", path+"/summary"+q, nil); len(r.Body["payments"].([]any)) != 0 {
		t.Fatalf("settled payment still outstanding: %s", r.Raw)
	}
	b.must(409, "GET", path+"/summary?start=2026-11-30&end=2026-12-01", nil)
	a.must(204, "POST", path+"/leave", nil)
	a.must(404, "GET", path+"/members", nil)
	b.must(204, "POST", path+"/invite", map[string]any{"email": "shared-a@example.com"})
	a.must(404, "GET", path+"/expenses"+q, nil)
	if r := a.must(200, "GET", "/api/shared", nil); !strings.Contains(r.Raw, `"status":"invited"`) {
		t.Fatalf("missing reinvitation: %s", r.Raw)
	}
	a.must(204, "DELETE", path+"/invite", nil)
	a.must(404, "POST", path+"/accept", nil)
	b.must(204, "POST", path+"/invite", map[string]any{"email": "shared-a@example.com"})
	a.must(204, "POST", path+"/accept", nil)
	if r := a.must(200, "GET", path+"/expenses"+q, nil); !strings.Contains(r.Raw, "Secret groceries") {
		t.Fatalf("history missing after rejoin: %s", r.Raw)
	}
	if r := a.must(200, "GET", path+"/closures", nil); !strings.Contains(r.Raw, payment) {
		t.Fatalf("payment missing after rejoin: %s", r.Raw)
	}
	b.must(204, "POST", path+"/invite", map[string]any{"email": "shared-c@example.com"})
}

func TestSharedAPIUsesMembersOnExpenseDate(t *testing.T) {
	e := newEnv(t)
	e.clock.Set(time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC))
	a := e.signup("cohort-a@example.com")
	b := e.signup("cohort-b@example.com")
	c := e.signup("cohort-c@example.com")
	aid := a.must(200, "GET", "/api/me", nil).str("id")
	bid := b.must(200, "GET", "/api/me", nil).str("id")
	cid := c.must(200, "GET", "/api/me", nil).str("id")
	group := a.must(201, "POST", "/api/shared", map[string]any{"name": "Home", "currency": "EUR"}).str("id")
	path := "/api/shared/" + group
	for _, x := range []struct {
		email  string
		client *client
	}{{"cohort-b@example.com", b}, {"cohort-c@example.com", c}} {
		a.must(204, "POST", path+"/invite", map[string]any{"email": x.email})
		x.client.must(204, "POST", path+"/accept", nil)
	}
	// Model earlier accepted memberships for the historical dates; the third
	// member joins on the current date. Lifecycle transitions have store tests.
	if _, err := e.st.DB.Exec(`UPDATE shared_membership_periods SET start_date='2026-11-01' WHERE group_id=? AND user_id IN (?,?)`, group, aid, bid); err != nil {
		t.Fatal(err)
	}
	for _, x := range []struct {
		payer, date string
		cents       int
	}{{aid, "2026-11-10", 3000}, {bid, "2026-11-11", 2000}, {aid, "2026-12-01", 500}, {cid, "2026-12-01", 300}} {
		a.must(201, "POST", path+"/expenses", map[string]any{"payer_id": x.payer, "date": x.date, "amount_cents": x.cents, "category": "Food", "description": "Shared"})
	}
	a.must(409, "POST", path+"/expenses", map[string]any{"payer_id": cid, "date": "2026-11-10", "amount_cents": 1, "category": "Food", "description": "Not yet a member"})
	result := a.must(200, "GET", path+"/summary?start=2026-11-01&end=2026-12-01", nil)
	cohorts := result.Body["cohorts"].([]any)
	payments := result.Body["payments"].([]any)
	if len(cohorts) != 2 || len(payments) != 2 {
		t.Fatalf("cohorts: %s", result.Raw)
	}
	amounts := map[string]float64{}
	for _, p := range payments {
		v := p.(map[string]any)
		amounts[v["from_user_id"].(string)] = v["amount_cents"].(float64)
	}
	if amounts[bid] != 1500 || amounts[cid] != 200 {
		t.Fatalf("unexpected combined payments: %s", result.Raw)
	}
	a.must(201, "POST", path+"/closures", map[string]any{"start": "2026-11-01", "end": "2026-12-01", "expected": result.Body["contributions"], "expected_payments": result.Body["payments"], "expected_cohorts": result.Body["cohorts"]})
	saved := a.must(200, "GET", path+"/summary?start=2026-11-01&end=2026-12-01", nil)
	if len(saved.Body["cohorts"].([]any)) != 2 {
		t.Fatalf("cohort snapshots missing: %s", saved.Raw)
	}
}

func TestSharedGroupCurrencies(t *testing.T) {
	e := newEnv(t)
	a := e.signup("currency-shared@example.com")
	for _, currency := range []string{"EUR", "USD"} {
		g := a.must(201, "POST", "/api/shared", map[string]any{"name": "Group " + currency, "currency": currency})
		if g.str("currency") != currency {
			t.Fatalf("currency: %s", g.Raw)
		}
	}
	a.must(409, "POST", "/api/shared", map[string]any{"name": "Invalid", "currency": "GBP"})
}
