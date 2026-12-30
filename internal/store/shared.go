package store

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"time"

	"pulse/internal/auth"
	"pulse/internal/shared"
)

// SharedGroup is a separate ledger; it never creates personal transactions.
type SharedGroup struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Currency  string `json:"currency"`
	CreatedBy string `json:"created_by"`
	Status    string `json:"status"`
}

type SharedExpense struct {
	ID             string `json:"id"`
	GroupID        string `json:"group_id"`
	PayerID        string `json:"payer_id"`
	CreatedBy      string `json:"created_by"`
	AmountCents    int64  `json:"amount_cents"`
	Date           string `json:"date"`
	Category       string `json:"category"`
	DescriptionEnc []byte `json:"-"`
}

func validSharedDate(v string) bool {
	d, err := time.Parse("2006-01-02", v)
	return err == nil && d.Format("2006-01-02") == v
}

// SharedMember checks accepted membership without exposing group existence.
func SharedMember(ctx context.Context, q execer, groupID, userID string) error {
	var one int
	err := q.QueryRowContext(ctx, `SELECT 1 FROM shared_members m WHERE m.group_id=? AND m.user_id=? AND m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)`, groupID, userID).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func (s *Store) CreateSharedGroup(ctx context.Context, userID string, g SharedGroup) error {
	if g.ID == "" || g.Name == "" || (g.Currency != "EUR" && g.Currency != "USD") {
		return Conflict("Grupo inválido.")
	}
	return s.Tx(ctx, func(tx *sql.Tx) error {
		now := s.Clock.Now().UTC()
		if _, err := tx.ExecContext(ctx, `INSERT INTO shared_groups(id,name,currency,created_by,created_at) VALUES(?,?,?,?,?)`, g.ID, g.Name, g.Currency, userID, TS(now)); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO shared_members(group_id,user_id,status) VALUES(?,?,'accepted')`, g.ID, userID); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, `INSERT INTO shared_membership_periods(id,group_id,user_id,start_date) VALUES(?,?,?,?)`, auth.NewID(), g.ID, userID, now.Format("2006-01-02"))
		return err
	})
}

func (s *Store) SharedGroups(ctx context.Context, userID string) ([]SharedGroup, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT g.id,g.name,g.currency,g.created_by,CASE WHEN r.user_id IS NOT NULL THEN 'invited' ELSE m.status END FROM shared_groups g JOIN shared_members m ON m.group_id=g.id LEFT JOIN shared_reinvitations r ON r.group_id=m.group_id AND r.user_id=m.user_id WHERE m.user_id=? AND (r.user_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)) ORDER BY g.name,g.id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedGroup{}
	for rows.Next() {
		var g SharedGroup
		if err := rows.Scan(&g.ID, &g.Name, &g.Currency, &g.CreatedBy, &g.Status); err != nil {
			return nil, err
		}
		out = append(out, g)
	}
	return out, rows.Err()
}

// InviteSharedMember only allows the creator to invite an existing, active user.
func (s *Store) InviteSharedMember(ctx context.Context, groupID, userID, email string) error {
	return s.Tx(ctx, func(tx *sql.Tx) error {
		var creator string
		if err := tx.QueryRowContext(ctx, `SELECT g.created_by FROM shared_groups g JOIN shared_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)`, groupID, userID).Scan(&creator); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if creator != userID {
			return ErrNotFound
		}
		var invitee string
		if err := tx.QueryRowContext(ctx, `SELECT id FROM users WHERE email=? COLLATE NOCASE AND disabled_at IS NULL`, email).Scan(&invitee); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		var departed int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_departures WHERE group_id=? AND user_id=?`, groupID, invitee).Scan(&departed); err != nil {
			return err
		}
		var err error
		if departed > 0 {
			_, err = tx.ExecContext(ctx, `INSERT INTO shared_reinvitations(group_id,user_id) VALUES(?,?)`, groupID, invitee)
		} else {
			_, err = tx.ExecContext(ctx, `INSERT INTO shared_members(group_id,user_id,status) VALUES(?,?,'invited')`, groupID, invitee)
		}
		if isUnique(err) {
			return Conflict("La persona ya pertenece al grupo o tiene una invitación.")
		}
		if err != nil {
			return err
		}
		return s.sharedAlertsTx(ctx, tx, groupID, userID, "invitation", invitee)
	})
}

func (s *Store) AcceptSharedInvite(ctx context.Context, groupID, userID string) error {
	return s.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `DELETE FROM shared_reinvitations WHERE group_id=? AND user_id=?`, groupID, userID)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n > 0 {

			if err := affected(tx.ExecContext(ctx, `DELETE FROM shared_departures WHERE group_id=? AND user_id=?`, groupID, userID)); err != nil {
				return err
			}
		} else {

			if err := affected(tx.ExecContext(ctx, `UPDATE shared_members SET status='accepted' WHERE group_id=? AND user_id=? AND status='invited'`, groupID, userID)); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO shared_membership_periods(id,group_id,user_id,start_date) VALUES(?,?,?,?)`, auth.NewID(), groupID, userID, s.Clock.Now().UTC().Format("2006-01-02")); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE shared_groups SET created_by=? WHERE id=? AND EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=shared_groups.id AND d.user_id=shared_groups.created_by)`, userID, groupID)
		return err
	})
}
func (s *Store) AddSharedExpense(ctx context.Context, e SharedExpense) error {
	if e.ID == "" || !validSharedDate(e.Date) || e.AmountCents <= 0 || e.AmountCents > 100000000 || e.Category == "" || len(e.DescriptionEnc) == 0 {
		return Conflict("Gasto inválido.")
	}
	return s.Tx(ctx, func(tx *sql.Tx) error {
		if err := SharedMember(ctx, tx, e.GroupID, e.CreatedBy); err != nil {
			return err
		}
		if e.Date > s.Clock.Now().UTC().Format("2006-01-02") {
			return Conflict("La fecha del gasto no puede estar en el futuro (calendario UTC).")
		}
		members, err := sharedDateMembers(ctx, tx, e.GroupID, e.Date)
		if err != nil {
			return err
		}
		if len(members) < 2 {
			return Conflict("Se necesitan al menos dos miembros en la fecha del gasto.")
		}
		payerFound := false
		for _, member := range members {
			if member == e.PayerID {
				payerFound = true
				break
			}
		}
		if !payerFound {
			return Conflict("Quien pagó debe ser miembro en la fecha del gasto.")
		}
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_closures WHERE group_id=? AND start_date<=? AND end_date>=?`, e.GroupID, e.Date, e.Date).Scan(&count); err != nil {
			return err
		}
		if count > 0 {
			return Conflict("El periodo ya está cerrado.")
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO shared_expenses(id,group_id,payer_id,created_by,amount_cents,expense_date,category,description_enc,created_at) VALUES(?,?,?,?,?,?,?,?,?)`, e.ID, e.GroupID, e.PayerID, e.CreatedBy, e.AmountCents, e.Date, e.Category, e.DescriptionEnc, s.now())
		if err != nil {
			return err
		}
		return s.sharedAlertsTx(ctx, tx, e.GroupID, e.CreatedBy, "expense", "")
	})
}

func (s *Store) SharedSummary(ctx context.Context, groupID, userID, start, end string) ([]shared.Contribution, []shared.Payment, error) {
	if !validSharedDate(start) || !validSharedDate(end) || start > end {
		return nil, nil, Conflict("Periodo inválido.")
	}
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, nil, err
	}
	// Closed periods must use their immutable snapshot, especially when members
	// have left or rejoined since the closure.
	var closureID string
	err := s.DB.QueryRowContext(ctx, `SELECT id FROM shared_closures WHERE group_id=? AND start_date=? AND end_date=?`, groupID, start, end).Scan(&closureID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, nil, err
	}
	if err == nil {
		rows, err := s.DB.QueryContext(ctx, `SELECT user_id,amount_cents FROM shared_closure_contributions WHERE closure_id=? ORDER BY user_id`, closureID)
		if err != nil {
			return nil, nil, err
		}
		cs := []shared.Contribution{}
		for rows.Next() {
			var c shared.Contribution
			if err := rows.Scan(&c.UserID, &c.AmountCents); err != nil {
				rows.Close()
				return nil, nil, err
			}
			cs = append(cs, c)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return nil, nil, err
		}
		rows, err = s.DB.QueryContext(ctx, `SELECT from_user_id,to_user_id,amount_cents FROM shared_payments WHERE closure_id=? AND paid_at IS NULL ORDER BY from_user_id,to_user_id`, closureID)
		if err != nil {
			return nil, nil, err
		}
		defer rows.Close()
		payments := []shared.Payment{}
		for rows.Next() {
			var p shared.Payment
			if err := rows.Scan(&p.FromUserID, &p.ToUserID, &p.AmountCents); err != nil {
				return nil, nil, err
			}
			payments = append(payments, p)
		}
		return cs, payments, rows.Err()
	}
	var overlapping int
	if err := s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_closures WHERE group_id=? AND start_date<=? AND end_date>=?`, groupID, end, start).Scan(&overlapping); err != nil {
		return nil, nil, err
	}
	if overlapping > 0 {
		return nil, nil, Conflict("El periodo se solapa con un cierre. Selecciona exactamente sus fechas o un periodo sin cerrar.")
	}
	cs, payments, _, err := sharedCalculate(ctx, s.DB, groupID, start, end)
	return cs, payments, err
}

// CloseSharedPeriod computes and saves the snapshot in the same write transaction.
func (s *Store) CloseSharedPeriod(ctx context.Context, groupID, userID, start, end string) (string, error) {
	return s.CloseSharedPeriodChecked(ctx, groupID, userID, start, end, nil)
}

// CloseSharedPeriodChecked rejects a stale preview in the same transaction that saves the closure.
func (s *Store) CloseSharedPeriodChecked(ctx context.Context, groupID, userID, start, end string, expected []shared.Contribution) (string, error) {
	return s.CloseSharedPeriodPreviewChecked(ctx, groupID, userID, start, end, expected, nil, nil)
}

// CloseSharedPeriodPreviewChecked validates both contributions and the combined cohort payments.
func (s *Store) CloseSharedPeriodPreviewChecked(ctx context.Context, groupID, userID, start, end string, expected []shared.Contribution, expectedPayments []shared.Payment, expectedCohorts []shared.Cohort) (string, error) {
	if !validSharedDate(start) || !validSharedDate(end) || start > end {
		return "", Conflict("Periodo inválido.")
	}
	if end > s.Clock.Now().UTC().Format("2006-01-02") {
		return "", Conflict("No se puede cerrar una fecha futura (calendario UTC).")
	}
	id := auth.NewID()
	err := s.Tx(ctx, func(tx *sql.Tx) error {
		if err := SharedMember(ctx, tx, groupID, userID); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_closures WHERE group_id=? AND start_date<=? AND end_date>=?`, groupID, end, start).Scan(&count); err != nil {
			return err
		}
		if count > 0 {
			return Conflict("El periodo se solapa con otro cierre.")
		}
		cs, payments, cohorts, err := sharedCalculate(ctx, tx, groupID, start, end)
		if err != nil {
			return err
		}
		if expected != nil {
			if len(expected) != len(cs) {
				return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
			}
			byUser := make(map[string]int64, len(expected))
			for _, c := range expected {
				if _, exists := byUser[c.UserID]; exists {
					return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
				}
				byUser[c.UserID] = c.AmountCents
			}
			for _, c := range cs {
				amount, exists := byUser[c.UserID]
				if !exists || amount != c.AmountCents {
					return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
				}
			}
		}
		if expectedCohorts != nil && !reflect.DeepEqual(expectedCohorts, cohorts) {
			return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
		}
		if expectedPayments != nil {
			if len(expectedPayments) != len(payments) {
				return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
			}
			type pair struct{ from, to string }
			want := map[pair]int64{}
			for _, p := range expectedPayments {
				k := pair{p.FromUserID, p.ToUserID}
				if _, exists := want[k]; exists {
					return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
				}
				want[k] = p.AmountCents
			}
			for _, p := range payments {
				amount, exists := want[pair{p.FromUserID, p.ToUserID}]
				if !exists || amount != p.AmountCents {
					return Conflict("Las aportaciones cambiaron. Revisa el resumen antes de cerrar.")
				}
			}
		}
		if len(cs) == 0 {
			return Conflict("No hay gastos para cerrar en este periodo.")
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO shared_closures(id,group_id,start_date,end_date,created_by,created_at) VALUES(?,?,?,?,?,?)`, id, groupID, start, end, userID, s.now()); err != nil {
			return err
		}
		for i, cohort := range cohorts {
			if _, err = tx.ExecContext(ctx, `INSERT INTO shared_closure_cohorts(closure_id,cohort_order) VALUES(?,?)`, id, i); err != nil {
				return err
			}
			for _, c := range cohort.Contributions {
				if _, err = tx.ExecContext(ctx, `INSERT INTO shared_cohort_contributions(closure_id,cohort_order,user_id,amount_cents) VALUES(?,?,?,?)`, id, i, c.UserID, c.AmountCents); err != nil {
					return err
				}
			}
			for _, p := range cohort.Payments {
				if _, err = tx.ExecContext(ctx, `INSERT INTO shared_cohort_payments(closure_id,cohort_order,from_user_id,to_user_id,amount_cents) VALUES(?,?,?,?,?)`, id, i, p.FromUserID, p.ToUserID, p.AmountCents); err != nil {
					return err
				}
			}
		}
		for _, c := range cs {
			if _, err = tx.ExecContext(ctx, `INSERT INTO shared_closure_contributions(closure_id,user_id,amount_cents) VALUES(?,?,?)`, id, c.UserID, c.AmountCents); err != nil {
				return err
			}
		}
		for _, p := range payments {
			if _, err = tx.ExecContext(ctx, `INSERT INTO shared_payments(id,closure_id,from_user_id,to_user_id,amount_cents) VALUES(?,?,?,?,?)`, auth.NewID(), id, p.FromUserID, p.ToUserID, p.AmountCents); err != nil {
				return err
			}
		}
		return s.sharedAlertsTx(ctx, tx, groupID, userID, "closure", "")
	})
	if err != nil {
		return "", err
	}
	return id, nil
}

func (s *Store) RecordSharedPayment(ctx context.Context, groupID, userID, paymentID, method string) error {
	if method != "cash" && method != "bank" {
		return Conflict("Método inválido.")
	}
	return s.Tx(ctx, func(tx *sql.Tx) error {
		if err := SharedMember(ctx, tx, groupID, userID); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `UPDATE shared_payments SET method=?,paid_at=?,recorded_by=? WHERE id=? AND paid_at IS NULL AND ((from_user_id=? OR to_user_id=?) OR (EXISTS (SELECT 1 FROM shared_closures c JOIN shared_groups g ON g.id=c.group_id WHERE c.id=shared_payments.closure_id AND g.created_by=? AND g.id=?) AND EXISTS (SELECT 1 FROM shared_closures c JOIN shared_departures d ON d.group_id=c.group_id WHERE c.id=shared_payments.closure_id AND d.user_id IN (shared_payments.from_user_id,shared_payments.to_user_id)))) AND closure_id IN (SELECT id FROM shared_closures WHERE group_id=?)`, method, s.now(), userID, paymentID, userID, userID, userID, groupID, groupID)
		if err := affected(res, err); err != nil {
			return err
		}
		return s.sharedAlertsTx(ctx, tx, groupID, userID, "payment", "")
	})
}

type SharedMemberInfo struct {
	UserID  string                    `json:"user_id"`
	Email   string                    `json:"email"`
	Status  string                    `json:"status"`
	Periods []shared.MembershipPeriod `json:"periods"`
}

func (s *Store) SharedMembers(ctx context.Context, groupID, userID string) ([]SharedMemberInfo, error) {
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT m.user_id,CASE WHEN du.user_id IS NOT NULL THEN '' ELSE u.email END,CASE WHEN d.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM shared_reinvitations ri WHERE ri.group_id=m.group_id AND ri.user_id=m.user_id) THEN 'reinvited' WHEN d.user_id IS NOT NULL THEN 'left' ELSE m.status END FROM shared_members m JOIN users u ON u.id=m.user_id LEFT JOIN shared_deleted_users du ON du.user_id=u.id LEFT JOIN shared_departures d ON d.group_id=m.group_id AND d.user_id=m.user_id WHERE m.group_id=? ORDER BY u.email`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedMemberInfo{}
	for rows.Next() {
		var m SharedMemberInfo
		if err := rows.Scan(&m.UserID, &m.Email, &m.Status); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	periods, err := sharedMembershipHistory(ctx, s.DB, groupID)
	if err != nil {
		return nil, err
	}
	byUser := map[string][]shared.MembershipPeriod{}
	for _, p := range periods {
		byUser[p.UserID] = append(byUser[p.UserID], p)
	}
	for i := range out {
		out[i].Periods = byUser[out[i].UserID]
		if out[i].Periods == nil {
			out[i].Periods = []shared.MembershipPeriod{}
		}
	}
	return out, nil
}

func (s *Store) SharedExpenses(ctx context.Context, groupID, userID, start, end string) ([]SharedExpense, error) {
	if !validSharedDate(start) || !validSharedDate(end) || start > end {
		return nil, Conflict("Periodo inválido.")
	}
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT id,group_id,payer_id,created_by,amount_cents,expense_date,category,description_enc FROM shared_expenses WHERE group_id=? AND expense_date BETWEEN ? AND ? ORDER BY expense_date DESC,id`, groupID, start, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedExpense{}
	for rows.Next() {
		var e SharedExpense
		if err := rows.Scan(&e.ID, &e.GroupID, &e.PayerID, &e.CreatedBy, &e.AmountCents, &e.Date, &e.Category, &e.DescriptionEnc); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

type SharedClosure struct {
	ID        string `json:"id"`
	StartDate string `json:"start_date"`
	EndDate   string `json:"end_date"`
	CreatedBy string `json:"created_by"`
	CreatedAt string `json:"created_at"`
}

type SharedRecordedPayment struct {
	ID          string  `json:"id"`
	ClosureID   string  `json:"closure_id"`
	FromUserID  string  `json:"from_user_id"`
	ToUserID    string  `json:"to_user_id"`
	AmountCents int64   `json:"amount_cents"`
	Method      *string `json:"method"`
	PaidAt      *string `json:"paid_at"`
	RecordedBy  *string `json:"recorded_by"`
}

func (s *Store) SharedClosures(ctx context.Context, groupID, userID string) ([]SharedClosure, []SharedRecordedPayment, error) {
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT id,start_date,end_date,created_by,created_at FROM shared_closures WHERE group_id=? ORDER BY start_date DESC,id`, groupID)
	if err != nil {
		return nil, nil, err
	}
	closures := []SharedClosure{}
	for rows.Next() {
		var c SharedClosure
		if err := rows.Scan(&c.ID, &c.StartDate, &c.EndDate, &c.CreatedBy, &c.CreatedAt); err != nil {
			rows.Close()
			return nil, nil, err
		}
		closures = append(closures, c)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, nil, err
	}
	rows, err = s.DB.QueryContext(ctx, `SELECT p.id,p.closure_id,p.from_user_id,p.to_user_id,p.amount_cents,p.method,p.paid_at,p.recorded_by FROM shared_payments p JOIN shared_closures c ON c.id=p.closure_id WHERE c.group_id=? ORDER BY p.id`, groupID)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	payments := []SharedRecordedPayment{}
	for rows.Next() {
		var p SharedRecordedPayment
		if err := rows.Scan(&p.ID, &p.ClosureID, &p.FromUserID, &p.ToUserID, &p.AmountCents, &p.Method, &p.PaidAt, &p.RecordedBy); err != nil {
			return nil, nil, err
		}
		payments = append(payments, p)
	}
	return closures, payments, rows.Err()
}

type SharedSnapshot struct {
	ClosureID   string `json:"closure_id"`
	UserID      string `json:"user_id"`
	AmountCents int64  `json:"amount_cents"`
}

func (s *Store) SharedSnapshots(ctx context.Context, groupID, userID string) ([]SharedSnapshot, error) {
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT c.id,sc.user_id,sc.amount_cents FROM shared_closure_contributions sc JOIN shared_closures c ON c.id=sc.closure_id WHERE c.group_id=? ORDER BY c.id,sc.user_id`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedSnapshot{}
	for rows.Next() {
		var v SharedSnapshot
		if err := rows.Scan(&v.ClosureID, &v.UserID, &v.AmountCents); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Store) DeclineSharedInvite(ctx context.Context, groupID, userID string) error {
	return s.Tx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, `DELETE FROM shared_reinvitations WHERE group_id=? AND user_id=?`, groupID, userID)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n > 0 {
			return nil
		}
		return affected(tx.ExecContext(ctx, `DELETE FROM shared_members WHERE group_id=? AND user_id=? AND status='invited'`, groupID, userID))
	})
}

// leaveSharedTx revokes access while preserving dated membership and history.
func (s *Store) leaveSharedTx(ctx context.Context, tx *sql.Tx, groupID, userID string) error {
	if err := SharedMember(ctx, tx, groupID, userID); err != nil {
		return err
	}
	var count int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_expenses e WHERE e.group_id=? AND NOT EXISTS (SELECT 1 FROM shared_closures c WHERE c.group_id=e.group_id AND e.expense_date BETWEEN c.start_date AND c.end_date)`, groupID).Scan(&count); err != nil {
		return err
	}
	var remaining int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_members m WHERE m.group_id=? AND m.user_id<>? AND m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)`, groupID, userID).Scan(&remaining); err != nil {
		return err
	}
	if count > 0 && remaining == 0 {
		return Conflict("El último miembro debe cerrar los gastos pendientes antes de salir.")
	}
	if remaining == 0 {
		var unpaid int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_payments p JOIN shared_closures c ON c.id=p.closure_id WHERE c.group_id=? AND p.paid_at IS NULL`, groupID).Scan(&unpaid); err != nil {
			return err
		}
		if unpaid > 0 {
			return Conflict("El último miembro debe registrar todos los pagos pendientes antes de salir.")
		}
	}
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_payments p JOIN shared_closures c ON c.id=p.closure_id WHERE c.group_id=? AND p.paid_at IS NULL AND (p.from_user_id=? OR p.to_user_id=?)`, groupID, userID, userID).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return Conflict("Registra los pagos pendientes antes de salir.")
	}
	now := s.Clock.Now().UTC()
	if err := affected(tx.ExecContext(ctx, `UPDATE shared_membership_periods SET end_date=? WHERE group_id=? AND user_id=? AND end_date IS NULL`, now.Format("2006-01-02"), groupID, userID)); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO shared_departures(group_id,user_id,left_at) VALUES(?,?,?)`, groupID, userID, TS(now)); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE shared_alerts SET read_at=COALESCE(read_at,?) WHERE group_id=? AND user_id=?`, TS(now), groupID, userID); err != nil {
		return err
	}
	// The remaining accepted member with the lowest ID takes ownership. If nobody
	// remains, the ledger stays archived without changing its historical owner.
	_, err := tx.ExecContext(ctx, `UPDATE shared_groups SET created_by=COALESCE((SELECT m.user_id FROM shared_members m WHERE m.group_id=? AND m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id) ORDER BY m.user_id LIMIT 1),created_by) WHERE id=? AND created_by=?`, groupID, groupID, userID)
	return err
}

func (s *Store) LeaveSharedGroup(ctx context.Context, groupID, userID string) error {
	return s.Tx(ctx, func(tx *sql.Tx) error { return s.leaveSharedTx(ctx, tx, groupID, userID) })
}
