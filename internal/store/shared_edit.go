package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"strings"

	"pulse/internal/auth"
)

// SharedExpenseOwner identifies the key needed to encrypt an edited description.
// The membership check must happen before returning information about the record.
func (s *Store) SharedExpenseOwner(ctx context.Context, groupID, userID, expenseID string) (string, []byte, error) {
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return "", nil, err
	}
	var owner string
	var ciphertext []byte
	err := s.DB.QueryRowContext(ctx, `SELECT created_by,description_enc FROM shared_expenses WHERE group_id=? AND id=?`, groupID, expenseID).Scan(&owner, &ciphertext)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil, ErrNotFound
	}
	return owner, ciphertext, err
}

// ChangeSharedExpense performs authorization, date validation, closure checks,
// mutation and audit in one transaction so a concurrent closure cannot be altered.
func (s *Store) ChangeSharedExpense(ctx context.Context, groupID, userID, id string, replacement *SharedExpense, previousDescription []byte, descriptionChanged bool) error {
	return s.Tx(ctx, func(tx *sql.Tx) error {
		if err := SharedMember(ctx, tx, groupID, userID); err != nil {
			return err
		}
		var old SharedExpense
		err := tx.QueryRowContext(ctx, `SELECT payer_id,created_by,amount_cents,expense_date,category,description_enc FROM shared_expenses WHERE group_id=? AND id=?`, groupID, id).Scan(&old.PayerID, &old.CreatedBy, &old.AmountCents, &old.Date, &old.Category, &old.DescriptionEnc)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		var closed int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_closures WHERE group_id=? AND start_date<=? AND end_date>=?`, groupID, old.Date, old.Date).Scan(&closed); err != nil {
			return err
		}
		if closed > 0 {
			return Conflict("El periodo ya está cerrado.")
		}
		action, fields := "deleted", ""
		if replacement == nil {
			if err := affected(tx.ExecContext(ctx, `DELETE FROM shared_expenses WHERE group_id=? AND id=?`, groupID, id)); err != nil {
				return err
			}
		} else {
			e := replacement
			if e.CreatedBy != old.CreatedBy || !bytes.Equal(previousDescription, old.DescriptionEnc) {
				return Conflict("El gasto cambió. Actualiza e inténtalo de nuevo.")
			}
			if !validSharedDate(e.Date) || e.Date > s.Clock.Now().UTC().Format("2006-01-02") || e.AmountCents <= 0 || e.AmountCents > 100000000 || e.Category == "" || len(e.DescriptionEnc) == 0 {
				return Conflict("Gasto inválido.")
			}
			if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_closures WHERE group_id=? AND start_date<=? AND end_date>=?`, groupID, e.Date, e.Date).Scan(&closed); err != nil {
				return err
			}
			if closed > 0 {
				return Conflict("El periodo ya está cerrado.")
			}
			members, err := sharedDateMembers(ctx, tx, groupID, e.Date)
			if err != nil {
				return err
			}
			if len(members) < 2 {
				return Conflict("Se necesitan al menos dos miembros en la fecha del gasto.")
			}
			found := false
			for _, member := range members {
				if member == e.PayerID {
					found = true
					break
				}
			}
			if !found {
				return Conflict("Quien pagó debe ser miembro en la fecha del gasto.")
			}
			changed := []string{}
			if descriptionChanged {
				changed = append(changed, "description")
			}
			if old.Date != e.Date {
				changed = append(changed, "date")
			}
			if old.PayerID != e.PayerID {
				changed = append(changed, "payer")
			}
			if old.AmountCents != e.AmountCents {
				changed = append(changed, "amount")
			}
			if old.Category != e.Category {
				changed = append(changed, "category")
			}
			if len(changed) == 0 {
				return nil
			}
			action, fields = "edited", strings.Join(changed, ",")
			if err := affected(tx.ExecContext(ctx, `UPDATE shared_expenses SET payer_id=?,amount_cents=?,expense_date=?,category=?,description_enc=? WHERE group_id=? AND id=?`, e.PayerID, e.AmountCents, e.Date, e.Category, e.DescriptionEnc, groupID, id)); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, `INSERT INTO shared_expense_changes(id,group_id,expense_id,actor_id,action,changed_fields,created_at) VALUES(?,?,?,?,?,?,?)`, auth.NewID(), groupID, id, userID, action, fields, s.now())
		if err != nil {
			return err
		}
		return s.sharedAlertsTx(ctx, tx, groupID, userID, "expense", "")
	})
}

type SharedExpenseChange struct {
	ID        string `json:"id"`
	ExpenseID string `json:"expense_id"`
	ActorID   string `json:"actor_id"`
	Action    string `json:"action"`
	Fields    string `json:"fields"`
	CreatedAt string `json:"created_at"`
}

func (s *Store) SharedExpenseChanges(ctx context.Context, groupID, userID string) ([]SharedExpenseChange, error) {
	if err := SharedMember(ctx, s.DB, groupID, userID); err != nil {
		return nil, err
	}
	rows, err := s.DB.QueryContext(ctx, `SELECT id,expense_id,actor_id,action,changed_fields,created_at FROM shared_expense_changes WHERE group_id=? ORDER BY created_at DESC,id DESC`, groupID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedExpenseChange{}
	for rows.Next() {
		var c SharedExpenseChange
		if err := rows.Scan(&c.ID, &c.ExpenseID, &c.ActorID, &c.Action, &c.Fields, &c.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
