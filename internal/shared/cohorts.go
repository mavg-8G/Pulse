package shared

import (
	"encoding/json"
	"errors"
	"math"
	"sort"
)

// DatedExpense is an expense and the member who paid it.
type DatedExpense struct {
	Date        string
	PayerID     string
	AmountCents int64
}

// Cohort holds the contributions of one distinct set of members.
type Cohort struct {
	Members       []string       `json:"members"`
	Contributions []Contribution `json:"contributions"`
	Payments      []Payment      `json:"payments"`
}

// CalculateByMembership applies the pay-the-difference rule separately to each
// distinct set of members and combines opposite transfers into their net payment.
func CalculateByMembership(periods []MembershipPeriod, expenses []DatedExpense) ([]Contribution, []Payment, []Cohort, error) {
	type accumulator struct {
		members []string
		amounts map[string]int64
	}
	cohorts := map[string]*accumulator{}
	totals := map[string]int64{}
	for _, e := range expenses {
		if e.AmountCents <= 0 {
			return nil, nil, nil, errors.New("invalid expense amount")
		}
		members, err := MembersOn(periods, e.Date)
		if err != nil {
			return nil, nil, nil, err
		}
		if len(members) < 2 {
			return nil, nil, nil, errors.New("expense requires at least two members")
		}
		validPayer := false
		for _, id := range members {
			if id == e.PayerID {
				validPayer = true
				break
			}
		}
		if !validPayer {
			return nil, nil, nil, errors.New("payer is not a member on the expense date")
		}
		keyBytes, err := json.Marshal(members)
		if err != nil {
			return nil, nil, nil, err
		}
		key := string(keyBytes)
		c := cohorts[key]
		if c == nil {
			c = &accumulator{members: members, amounts: map[string]int64{}}
			for _, id := range members {
				c.amounts[id] = 0
			}
			cohorts[key] = c
		}
		if c.amounts[e.PayerID] > math.MaxInt64-e.AmountCents {
			return nil, nil, nil, errors.New("amount overflow")
		}
		c.amounts[e.PayerID] += e.AmountCents
	}
	keys := make([]string, 0, len(cohorts))
	for key := range cohorts {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	out := []Cohort{}
	type pair struct{ from, to string }
	combined := map[pair]int64{}
	for _, key := range keys {
		a := cohorts[key]
		cs := []Contribution{}
		for _, id := range a.members {
			amount := a.amounts[id]
			cs = append(cs, Contribution{id, amount})
			if totals[id] > math.MaxInt64-amount {
				return nil, nil, nil, errors.New("amount overflow")
			}
			totals[id] += amount
		}
		ps, err := Payments(cs)
		if err != nil {
			return nil, nil, nil, err
		}
		for _, p := range ps {
			k := pair{p.FromUserID, p.ToUserID}
			if combined[k] > math.MaxInt64-p.AmountCents {
				return nil, nil, nil, errors.New("amount overflow")
			}
			combined[k] += p.AmountCents
		}
		out = append(out, Cohort{a.members, cs, ps})
	}
	// Offset reciprocal obligations: two people need only transfer the difference.
	for p, amount := range combined {
		if p.from >= p.to {
			continue
		}
		reverse := pair{p.to, p.from}
		other := combined[reverse]
		if other == 0 {
			continue
		}
		switch {
		case amount > other:
			combined[p] = amount - other
			delete(combined, reverse)
		case other > amount:
			combined[reverse] = other - amount
			delete(combined, p)
		default:
			delete(combined, p)
			delete(combined, reverse)
		}
	}
	ids := make([]string, 0, len(totals))
	for id := range totals {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	cs := []Contribution{}
	for _, id := range ids {
		cs = append(cs, Contribution{id, totals[id]})
	}
	pairKeys := make([]pair, 0, len(combined))
	for p := range combined {
		pairKeys = append(pairKeys, p)
	}
	sort.Slice(pairKeys, func(i, j int) bool {
		if pairKeys[i].from == pairKeys[j].from {
			return pairKeys[i].to < pairKeys[j].to
		}
		return pairKeys[i].from < pairKeys[j].from
	})
	ps := []Payment{}
	for _, p := range pairKeys {
		ps = append(ps, Payment{p.from, p.to, combined[p]})
	}
	return cs, ps, out, nil
}
