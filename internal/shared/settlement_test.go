package shared

import (
	"reflect"
	"testing"
)

func TestPayments(t *testing.T) {
	tests := []struct {
		name string
		in   []Contribution
		want []Payment
	}{
		{"difference", []Contribution{{"a", 3000}, {"b", 2000}}, []Payment{{"b", "a", 1000}}},
		{"multiple", []Contribution{{"a", 3000}, {"b", 2000}, {"c", 1000}}, []Payment{{"b", "a", 1000}, {"c", "a", 2000}}},
		{"tie and remainder", []Contribution{{"b", 100}, {"a", 100}, {"c", 97}}, []Payment{{"c", "a", 2}, {"c", "b", 1}}},
		{"equal", []Contribution{{"a", 0}, {"b", 0}}, []Payment{}},
		{"sole member", []Contribution{{"a", 3000}}, []Payment{}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Payments(tc.in)
			if err != nil || !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, %v; want %v", got, err, tc.want)
			}
		})
	}
}

func TestPaymentsRejectsInvalidContributions(t *testing.T) {
	for _, in := range [][]Contribution{nil, {{"a", 1}, {"a", 2}}, {{"", 1}, {"b", 2}}, {{"a", -1}, {"b", 2}}} {
		if _, err := Payments(in); err == nil {
			t.Fatalf("accepted %v", in)
		}
	}
}
