package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type SharedAlertPreferences struct {
	Invitations bool `json:"invitations"`
	Expenses    bool `json:"expenses"`
	Closures    bool `json:"closures"`
	Payments    bool `json:"payments"`
}

func (s *Store) SharedAlertPreferences(ctx context.Context, user string) (SharedAlertPreferences, error) {
	p := SharedAlertPreferences{true, true, true, true}
	err := s.DB.QueryRowContext(ctx, `SELECT invitations,expenses,closures,payments FROM shared_alert_preferences WHERE user_id=?`, user).Scan(&p.Invitations, &p.Expenses, &p.Closures, &p.Payments)
	if errors.Is(err, sql.ErrNoRows) {
		err = nil
	}
	return p, err
}

func (s *Store) SetSharedAlertPreferences(ctx context.Context, user string, p SharedAlertPreferences) error {
	_, err := s.DB.ExecContext(ctx, `INSERT INTO shared_alert_preferences(user_id,invitations,expenses,closures,payments) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET invitations=excluded.invitations,expenses=excluded.expenses,closures=excluded.closures,payments=excluded.payments`, user, p.Invitations, p.Expenses, p.Closures, p.Payments)
	return err
}

// Alerts contain no expense descriptions or amounts. They are inserted in the
// same transaction as the event and only for recipients who opted in.
func (s *Store) sharedAlertsTx(ctx context.Context, tx *sql.Tx, groupID, actor, kind, recipient string) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO shared_alerts(id,group_id,user_id,kind,created_at)
	SELECT lower(hex(randomblob(16))),m.group_id,m.user_id,?,? FROM shared_members m
	LEFT JOIN shared_alert_preferences p ON p.user_id=m.user_id
	WHERE m.group_id=? AND m.user_id<>? AND (?='' OR m.user_id=?)
	AND ((?='invitation') OR (m.status='accepted' AND NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id)))
	AND CASE ? WHEN 'invitation' THEN COALESCE(p.invitations,1) WHEN 'expense' THEN COALESCE(p.expenses,1) WHEN 'closure' THEN COALESCE(p.closures,1) WHEN 'payment' THEN COALESCE(p.payments,1) ELSE 0 END=1`, kind, s.now(), groupID, actor, recipient, recipient, kind, kind)
	return err
}

type SharedAlert struct {
	ID        string  `json:"id"`
	GroupID   string  `json:"group_id"`
	GroupName string  `json:"group_name"`
	Kind      string  `json:"kind"`
	CreatedAt string  `json:"created_at"`
	ReadAt    *string `json:"read_at"`
}

func (s *Store) SharedAlerts(ctx context.Context, user string) ([]SharedAlert, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT a.id,a.group_id,g.name,a.kind,a.created_at,a.read_at FROM shared_alerts a JOIN shared_groups g ON g.id=a.group_id JOIN shared_members m ON m.group_id=a.group_id AND m.user_id=a.user_id WHERE a.user_id=? AND (NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id) OR (a.kind='invitation' AND EXISTS (SELECT 1 FROM shared_reinvitations r WHERE r.group_id=m.group_id AND r.user_id=m.user_id))) ORDER BY a.created_at DESC,a.id DESC LIMIT 100`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedAlert{}
	for rows.Next() {
		var a SharedAlert
		if err := rows.Scan(&a.ID, &a.GroupID, &a.GroupName, &a.Kind, &a.CreatedAt, &a.ReadAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) MarkSharedAlertRead(ctx context.Context, user, id string) error {
	return affected(s.DB.ExecContext(ctx, `UPDATE shared_alerts SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?`, s.now(), id, user))
}

// SharedPushEvents only exposes unread events to current members or invitees.
// Preference and membership are checked again before each delivery.
func (s *Store) SharedPushEvents(ctx context.Context, user string, since time.Time) ([]SharedAlert, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT a.id,a.group_id,a.kind,a.created_at FROM shared_alerts a JOIN shared_members m ON m.group_id=a.group_id AND m.user_id=a.user_id LEFT JOIN shared_alert_preferences p ON p.user_id=a.user_id WHERE a.user_id=? AND a.created_at>=? AND a.read_at IS NULL AND (NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id) OR (a.kind='invitation' AND EXISTS (SELECT 1 FROM shared_reinvitations r WHERE r.group_id=m.group_id AND r.user_id=m.user_id))) AND CASE a.kind WHEN 'invitation' THEN COALESCE(p.invitations,1) WHEN 'expense' THEN COALESCE(p.expenses,1) WHEN 'closure' THEN COALESCE(p.closures,1) WHEN 'payment' THEN COALESCE(p.payments,1) ELSE 0 END=1 ORDER BY a.created_at,a.id`, user, TS(since))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []SharedAlert{}
	for rows.Next() {
		var a SharedAlert
		if err := rows.Scan(&a.ID, &a.GroupID, &a.Kind, &a.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) SharedPushAllowed(ctx context.Context, user, id string) (bool, error) {
	var n int
	err := s.DB.QueryRowContext(ctx, `SELECT COUNT(*) FROM shared_alerts a JOIN shared_members m ON m.group_id=a.group_id AND m.user_id=a.user_id LEFT JOIN shared_alert_preferences p ON p.user_id=a.user_id WHERE a.id=? AND a.user_id=? AND a.read_at IS NULL AND (NOT EXISTS (SELECT 1 FROM shared_departures d WHERE d.group_id=m.group_id AND d.user_id=m.user_id) OR (a.kind='invitation' AND EXISTS (SELECT 1 FROM shared_reinvitations r WHERE r.group_id=m.group_id AND r.user_id=m.user_id))) AND CASE a.kind WHEN 'invitation' THEN COALESCE(p.invitations,1) WHEN 'expense' THEN COALESCE(p.expenses,1) WHEN 'closure' THEN COALESCE(p.closures,1) WHEN 'payment' THEN COALESCE(p.payments,1) ELSE 0 END=1`, id, user).Scan(&n)
	return n > 0, err
}
