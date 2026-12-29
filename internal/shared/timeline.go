package shared

import (
	"errors"
	"sort"
	"time"
)

// MembershipPeriod represents a member's presence over calendar dates. Start
// and End are inclusive. An empty End means the membership is ongoing.
// A missing Start is unknown history and cannot be used to infer participants.
type MembershipPeriod struct {
	UserID string `json:"user_id"`
	Start  string `json:"start"`
	End    string `json:"end"`
}

var ErrUnknownMembership = errors.New("membership history is incomplete")

func validDate(value string) bool {
	d, err := time.Parse("2006-01-02", value)
	return err == nil && d.Format("2006-01-02") == value
}

// MembersOn returns a deterministic set of members for a calendar day. It
// rejects incomplete or overlapping history instead of guessing who was present.
func MembersOn(periods []MembershipPeriod, date string) ([]string, error) {
	if !validDate(date) {
		return nil, errors.New("invalid date")
	}
	sorted := append([]MembershipPeriod(nil), periods...)
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].UserID == sorted[j].UserID {
			if sorted[i].Start != sorted[j].Start {
				return sorted[i].Start < sorted[j].Start
			}
			// A same-day departure and rejoin has identical starts. Closed
			// periods must sort before the ongoing period regardless of row order.
			if sorted[i].End == "" {
				return false
			}
			if sorted[j].End == "" {
				return true
			}
			return sorted[i].End < sorted[j].End
		}
		return sorted[i].UserID < sorted[j].UserID
	})
	out := []string{}
	var previous *MembershipPeriod
	for i := range sorted {
		p := &sorted[i]
		if p.UserID == "" {
			return nil, errors.New("invalid member")
		}
		if p.Start == "" {
			return nil, ErrUnknownMembership
		}
		if !validDate(p.Start) || (p.End != "" && (!validDate(p.End) || p.End < p.Start)) {
			return nil, errors.New("invalid membership period")
		}
		if previous != nil && previous.UserID == p.UserID && (previous.End == "" || previous.End > p.Start) {
			return nil, errors.New("overlapping membership periods")
		}
		if p.Start <= date && (p.End == "" || date <= p.End) {
			if len(out) == 0 || out[len(out)-1] != p.UserID {
				out = append(out, p.UserID)
			}
		}
		previous = p
	}
	return out, nil
}
