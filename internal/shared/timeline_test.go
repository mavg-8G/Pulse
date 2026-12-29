package shared

import (
	"errors"
	"reflect"
	"testing"
)

func TestMembersOnUsesMembershipPeriods(t *testing.T) {
	periods := []MembershipPeriod{{"b", "2026-01-01", ""}, {"a", "2026-01-01", "2026-02-01"}, {"a", "2026-03-01", ""}}
	for _, tc := range []struct {
		date string
		want []string
	}{
		{"2026-01-31", []string{"a", "b"}},
		{"2026-02-01", []string{"a", "b"}},
		{"2026-02-28", []string{"b"}},
		{"2026-03-01", []string{"a", "b"}},
	} {
		got, err := MembersOn(periods, tc.date)
		if err != nil || !reflect.DeepEqual(got, tc.want) {
			t.Errorf("%s: %v, %v; want %v", tc.date, got, err, tc.want)
		}
	}
}

func TestMembersOnRejectsUnknownOrAmbiguousHistory(t *testing.T) {
	if _, err := MembersOn([]MembershipPeriod{{"a", "", ""}}, "2026-01-01"); !errors.Is(err, ErrUnknownMembership) {
		t.Fatalf("unknown history: %v", err)
	}
	for _, periods := range [][]MembershipPeriod{
		{{"a", "2026-01-02", "2026-01-01"}},
		{{"a", "2026-01-01", ""}, {"a", "2026-02-01", ""}},
		{{"a", "2026-01-01", "2026-03-01"}, {"a", "2026-02-01", ""}},
		{{"a", "2026-02-30", ""}},
	} {
		if _, err := MembersOn(periods, "2026-02-01"); err == nil {
			t.Fatalf("accepted invalid history: %+v", periods)
		}
	}
}

func TestMembersOnSameDayRejoinIsOneMember(t *testing.T) {
	periods := []MembershipPeriod{{"a", "2026-01-01", ""}, {"a", "2026-01-01", "2026-01-01"}, {"b", "2026-01-01", ""}}
	got, err := MembersOn(periods, "2026-01-01")
	if err != nil || !reflect.DeepEqual(got, []string{"a", "b"}) {
		t.Fatalf("same-day rejoin: %v %v", got, err)
	}
}
