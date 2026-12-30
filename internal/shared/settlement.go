// Package shared implements calculations for shared expense closures.
package shared

import (
	"errors"
	"sort"
)

// Contribution is the total paid by a member during the selected period, in cents.
type Contribution struct {
	UserID      string `json:"user_id"`
	AmountCents int64  `json:"amount_cents"`
}

// Payment is a proposed transfer under the pay-the-difference rule.
type Payment struct {
	FromUserID  string `json:"from_user_id"`
	ToUserID    string `json:"to_user_id"`
	AmountCents int64  `json:"amount_cents"`
}

// Payments compares every contribution to the maximum. If several members share
// the maximum, each shortfall is distributed among them in user ID order. Any
// remainder cents go to the first recipients in that order. A sole member owes nothing.
func Payments(contributions []Contribution) ([]Payment, error) {
	if len(contributions) == 0 {
		return nil, errors.New("at least one member is required")
	}
	seen := make(map[string]bool, len(contributions))
	var max int64
	for _, c := range contributions {
		if c.UserID == "" || seen[c.UserID] || c.AmountCents < 0 {
			return nil, errors.New("invalid contribution")
		}
		seen[c.UserID] = true
		if c.AmountCents > max {
			max = c.AmountCents
		}
	}
	sorted := append([]Contribution(nil), contributions...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].UserID < sorted[j].UserID })
	var leaders []string
	for _, c := range sorted {
		if c.AmountCents == max {
			leaders = append(leaders, c.UserID)
		}
	}
	payments := []Payment{}
	for _, c := range sorted {
		difference := max - c.AmountCents
		if difference == 0 {
			continue
		}
		share, remainder := difference/int64(len(leaders)), difference%int64(len(leaders))
		for i, leader := range leaders {
			amount := share
			if int64(i) < remainder {
				amount++
			}
			if amount > 0 {
				payments = append(payments, Payment{c.UserID, leader, amount})
			}
		}
	}
	return payments, nil
}
