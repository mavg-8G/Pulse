package shared

import (
	"reflect"
	"testing"
)

func TestCalculateByMembershipKeepsDifferentGroupsSeparate(t *testing.T) {
	periods := []MembershipPeriod{{"a", "2026-01-01", ""}, {"b", "2026-01-01", ""}, {"c", "2026-02-01", ""}}
	expenses := []DatedExpense{{"2026-01-10", "a", 3000}, {"2026-01-11", "b", 2000}, {"2026-02-10", "a", 500}, {"2026-02-11", "c", 300}}
	cs, ps, cohorts, err := CalculateByMembership(periods, expenses)
	if err != nil {
		t.Fatal(err)
	}
	wantCS := []Contribution{{"a", 3500}, {"b", 2000}, {"c", 300}}
	wantPS := []Payment{{"b", "a", 1500}, {"c", "a", 200}}
	if !reflect.DeepEqual(cs, wantCS) || !reflect.DeepEqual(ps, wantPS) || len(cohorts) != 2 {
		t.Fatalf("got %+v %+v %+v", cs, ps, cohorts)
	}
}

func TestCalculateByMembershipRejectsAbsentPayer(t *testing.T) {
	periods := []MembershipPeriod{{"a", "2026-01-01", ""}, {"b", "2026-01-01", ""}, {"c", "2026-02-01", ""}}
	if _, _, _, err := CalculateByMembership(periods, []DatedExpense{{"2026-01-01", "c", 100}}); err == nil {
		t.Fatal("accepted payer who was absent")
	}
}

func TestCalculateByMembershipOffsetsOppositePayments(t *testing.T) {
	periods := []MembershipPeriod{{"a", "2026-01-01", ""}, {"b", "2026-01-01", ""}, {"c", "2026-02-01", ""}}
	expenses := []DatedExpense{{"2026-01-10", "a", 3000}, {"2026-01-11", "b", 2000}, {"2026-02-10", "a", 2000}, {"2026-02-11", "b", 5000}, {"2026-02-12", "c", 5000}}
	_, payments, _, err := CalculateByMembership(periods, expenses)
	if err != nil {
		t.Fatal(err)
	}
	want := []Payment{{"a", "b", 500}, {"a", "c", 1500}}
	if !reflect.DeepEqual(payments, want) {
		t.Fatalf("net payments: %+v; want %+v", payments, want)
	}
}
