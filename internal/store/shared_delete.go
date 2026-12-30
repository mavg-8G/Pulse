package store

import (
	"context"
	"database/sql"
	"pulse/internal/auth"
	"pulse/internal/crypto"
)

// DeleteUserPreservingShared atomically revokes group access, re-encrypts shared
// descriptions under a disabled anonymous identity, and removes personal data.
// This identity is historical only: it has no usable password or active session.
func (s *Store) DeleteUserPreservingShared(ctx context.Context, userID string, keys *crypto.Keyring) error {
	return s.Tx(ctx, func(tx *sql.Tx) error {
		var oldWrapped []byte
		if err := tx.QueryRowContext(ctx, `SELECT dek_enc FROM users WHERE id=?`, userID).Scan(&oldWrapped); err != nil {
			if err == sql.ErrNoRows {
				return ErrNotFound
			}
			return err
		}
		var open int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(DISTINCT e.id) FROM shared_expenses e JOIN shared_membership_periods p ON p.group_id=e.group_id AND p.user_id=? AND p.start_date<=e.expense_date AND (p.end_date IS NULL OR p.end_date>=e.expense_date) WHERE NOT EXISTS (SELECT 1 FROM shared_closures c WHERE c.group_id=e.group_id AND e.expense_date BETWEEN c.start_date AND c.end_date)`, userID).Scan(&open); err != nil {
			return err
		}
		if open > 0 {
			return Conflict("Cierra los gastos compartidos en los que participas antes de eliminar la cuenta.")
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM shared_reinvitations WHERE user_id=?`, userID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM shared_members WHERE user_id=? AND status='invited'`, userID); err != nil {
			return err
		}
		rows, err := tx.QueryContext(ctx, `SELECT m.group_id FROM shared_members m WHERE m.user_id=? AND m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)`, userID)
		if err != nil {
			return err
		}
		var groups []string
		for rows.Next() {
			var g string
			if err := rows.Scan(&g); err != nil {
				rows.Close()
				return err
			}
			groups = append(groups, g)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		for _, g := range groups {
			if err := s.leaveSharedTx(ctx, tx, g, userID); err != nil {
				return err
			}
		}
		var count int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_members WHERE user_id=?`, userID).Scan(&count); err != nil {
			return err
		}
		if count == 0 {
			return affected(tx.ExecContext(ctx, `DELETE FROM users WHERE id=?`, userID))
		}
		// Defer composite foreign keys while the whole historical identity is renamed.
		if _, err := tx.ExecContext(ctx, `PRAGMA defer_foreign_keys=ON`); err != nil {
			return err
		}
		anonymous := auth.NewID()
		wrapped := keys.NewDEK(anonymous)
		oldSeal, err := keys.Sealer(userID, oldWrapped)
		if err != nil {
			return err
		}
		newSeal, err := keys.Sealer(anonymous, wrapped)
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO users(id,email,password_hash,role,dek_enc,timezone,created_at,disabled_at) VALUES(?,?,'!','user',?,'UTC',?,?)`, anonymous, "deleted+"+anonymous+"@invalid.invalid", wrapped, s.now(), s.now()); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO shared_deleted_users(user_id) VALUES(?)`, anonymous); err != nil {
			return err
		}
		rows, err = tx.QueryContext(ctx, `SELECT id,description_enc FROM shared_expenses WHERE created_by=?`, userID)
		if err != nil {
			return err
		}
		type field struct {
			id   string
			blob []byte
		}
		var fields []field
		for rows.Next() {
			var f field
			if err := rows.Scan(&f.id, &f.blob); err != nil {
				rows.Close()
				return err
			}
			plain, err := oldSeal.OpenRecord(f.id, "shared.description", f.blob)
			if err != nil {
				rows.Close()
				return err
			}
			f.blob = newSeal.SealRecord(f.id, "shared.description", plain)
			fields = append(fields, f)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		for _, f := range fields {
			if _, err = tx.ExecContext(ctx, `UPDATE shared_expenses SET description_enc=? WHERE id=?`, f.blob, f.id); err != nil {
				return err
			}
		}
		for _, query := range []string{
			`UPDATE shared_members SET user_id=? WHERE user_id=?`,
			`UPDATE shared_departures SET user_id=? WHERE user_id=?`,
			`UPDATE shared_membership_periods SET user_id=? WHERE user_id=?`,
			`UPDATE shared_groups SET created_by=? WHERE created_by=?`,
			`UPDATE shared_expenses SET payer_id=? WHERE payer_id=?`,
			`UPDATE shared_expenses SET created_by=? WHERE created_by=?`,
			`UPDATE shared_expense_changes SET actor_id=? WHERE actor_id=?`,
			`UPDATE shared_closures SET created_by=? WHERE created_by=?`,
			`UPDATE shared_closure_contributions SET user_id=? WHERE user_id=?`,
			`UPDATE shared_cohort_contributions SET user_id=? WHERE user_id=?`,
			`UPDATE shared_cohort_payments SET from_user_id=? WHERE from_user_id=?`,
			`UPDATE shared_cohort_payments SET to_user_id=? WHERE to_user_id=?`,
			`UPDATE shared_payments SET from_user_id=? WHERE from_user_id=?`,
			`UPDATE shared_payments SET to_user_id=? WHERE to_user_id=?`,
			`UPDATE shared_payments SET recorded_by=? WHERE recorded_by=?`,
		} {
			if _, err = tx.ExecContext(ctx, query, anonymous, userID); err != nil {
				return err
			}
		}
		return affected(tx.ExecContext(ctx, `DELETE FROM users WHERE id=?`, userID))
	})
}
