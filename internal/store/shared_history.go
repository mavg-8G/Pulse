package store

import (
	"context"
	"database/sql"
	"errors"

	"pulse/internal/shared"
)

func sharedMembershipHistory(ctx context.Context, q execer, groupID string) ([]shared.MembershipPeriod, error) {
	rows, err := q.QueryContext(ctx, `SELECT user_id,start_date,end_date FROM shared_membership_periods WHERE group_id=? ORDER BY user_id,start_date,id`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []shared.MembershipPeriod{}
	for rows.Next() {
		var p shared.MembershipPeriod
		var end sql.NullString
		if err := rows.Scan(&p.UserID, &p.Start, &end); err != nil {
			return nil, err
		}
		if end.Valid {
			p.End = end.String
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func sharedDateMembers(ctx context.Context, q execer, groupID, date string) ([]string, error) {
	periods, err := sharedMembershipHistory(ctx, q, groupID)
	if err != nil {
		return nil, err
	}
	members, err := shared.MembersOn(periods, date)
	if err != nil {
		return nil, Conflict("No se puede determinar la pertenencia para esa fecha.")
	}
	return members, nil
}

func sharedCalculate(ctx context.Context, q execer, groupID, start, end string) ([]shared.Contribution, []shared.Payment, []shared.Cohort, error) {
	periods, err := sharedMembershipHistory(ctx, q, groupID)
	if err != nil {
		return nil, nil, nil, err
	}
	rows, err := q.QueryContext(ctx, `SELECT expense_date,payer_id,amount_cents FROM shared_expenses WHERE group_id=? AND expense_date BETWEEN ? AND ? ORDER BY expense_date,id`, groupID, start, end)
	if err != nil {
		return nil, nil, nil, err
	}
	defer rows.Close()
	expenses := []shared.DatedExpense{}
	for rows.Next() {
		var e shared.DatedExpense
		if err := rows.Scan(&e.Date, &e.PayerID, &e.AmountCents); err != nil {
			return nil, nil, nil, err
		}
		expenses = append(expenses, e)
	}
	if err = rows.Err(); err != nil {
		return nil, nil, nil, err
	}
	if len(expenses) == 0 {
		return []shared.Contribution{}, []shared.Payment{}, []shared.Cohort{}, nil
	}
	cs, ps, cohorts, err := shared.CalculateByMembership(periods, expenses)
	if err != nil {
		if errors.Is(err, shared.ErrUnknownMembership) {
			return nil, nil, nil, Conflict("Falta el historial de miembros para calcular este periodo.")
		}
		return nil, nil, nil, Conflict("No se puede calcular el periodo: comprueba los miembros y las fechas de los gastos.")
	}
	return cs, ps, cohorts, nil
}

// SharedCohorts returns a preview for an open period and the saved breakdown
// for a closed period. Legacy closures have no cohort detail and return [].
func (s *Store) SharedCohorts(ctx context.Context, groupID, userID, start, end string) ([]shared.Cohort, error) {
	if !validSharedDate(start) || !validSharedDate(end) || start > end {
		return nil, Conflict("Periodo inválido.")
	}
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, err
	}
	var closureID string
	err := s.DB.QueryRowContext(ctx, `SELECT id FROM shared_closures WHERE group_id=? AND start_date=? AND end_date=?`, groupID, start, end).Scan(&closureID)
	if errors.Is(err, sql.ErrNoRows) {
		_, _, cohorts, err := sharedCalculate(ctx, s.DB, groupID, start, end)
		return cohorts, err
	}
	if err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT cohort_order,user_id,amount_cents FROM shared_cohort_contributions WHERE closure_id=? ORDER BY cohort_order,user_id`, closureID)
	if err != nil {
		return nil, err
	}
	byOrder := map[int]*shared.Cohort{}
	order := []int{}
	for rows.Next() {
		var i int
		var c shared.Contribution
		if err := rows.Scan(&i, &c.UserID, &c.AmountCents); err != nil {
			rows.Close()
			return nil, err
		}
		cohort := byOrder[i]
		if cohort == nil {
			cohort = &shared.Cohort{Members: []string{}, Contributions: []shared.Contribution{}, Payments: []shared.Payment{}}
			byOrder[i] = cohort
			order = append(order, i)
		}
		cohort.Members = append(cohort.Members, c.UserID)
		cohort.Contributions = append(cohort.Contributions, c)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT cohort_order,from_user_id,to_user_id,amount_cents FROM shared_cohort_payments WHERE closure_id=? ORDER BY cohort_order,from_user_id,to_user_id`, closureID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var i int
		var p shared.Payment
		if err := rows.Scan(&i, &p.FromUserID, &p.ToUserID, &p.AmountCents); err != nil {
			return nil, err
		}
		if byOrder[i] == nil {
			return nil, errors.New("invalid closure cohort")
		}
		byOrder[i].Payments = append(byOrder[i].Payments, p)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	out := []shared.Cohort{}
	for _, i := range order {
		out = append(out, *byOrder[i])
	}
	return out, nil
}
