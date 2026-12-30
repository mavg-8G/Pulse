package api

import (
	"net/http"
	"strings"

	"pulse/internal/auth"
	"pulse/internal/shared"
	"pulse/internal/store"
)

func (s *Server) sharedGroups(w http.ResponseWriter, r *http.Request) error {
	gs, err := s.store.SharedGroups(r.Context(), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, gs)
	return nil
}

func (s *Server) sharedAlerts(w http.ResponseWriter, r *http.Request) error {
	alerts, err := s.store.SharedAlerts(r.Context(), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, alerts)
	return nil
}
func (s *Server) readSharedAlert(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.MarkSharedAlertRead(r.Context(), ident(r).user.ID, r.PathValue("alert")); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}
func (s *Server) getSharedAlertPreferences(w http.ResponseWriter, r *http.Request) error {
	p, err := s.store.SharedAlertPreferences(r.Context(), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, p)
	return nil
}
func (s *Server) putSharedAlertPreferences(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Invitations *bool `json:"invitations"`
		Expenses    *bool `json:"expenses"`
		Closures    *bool `json:"closures"`
		Payments    *bool `json:"payments"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if in.Invitations == nil || in.Expenses == nil || in.Closures == nil || in.Payments == nil {
		return badRequest("Selecciona todas las preferencias.")
	}
	p := store.SharedAlertPreferences{Invitations: *in.Invitations, Expenses: *in.Expenses, Closures: *in.Closures, Payments: *in.Payments}
	if err := s.store.SetSharedAlertPreferences(r.Context(), ident(r).user.ID, p); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}
func (s *Server) createSharedGroup(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name     string `json:"name"`
		Currency string `json:"currency"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	name, err := cleanText(in.Name, 60, "El nombre")
	if err != nil {
		return err
	}
	if name == "" {
		return badRequest("El grupo necesita un nombre.")
	}
	g := store.SharedGroup{ID: auth.NewID(), Name: name, Currency: in.Currency, CreatedBy: ident(r).user.ID, Status: "accepted"}
	if err = s.store.CreateSharedGroup(r.Context(), g.CreatedBy, g); err != nil {
		return err
	}
	writeJSON(w, 201, g)
	return nil
}
func (s *Server) inviteShared(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email string `json:"email"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if err := s.store.InviteSharedMember(r.Context(), r.PathValue("group"), ident(r).user.ID, strings.TrimSpace(in.Email)); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}
func (s *Server) acceptShared(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.AcceptSharedInvite(r.Context(), r.PathValue("group"), ident(r).user.ID); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}
func (s *Server) sharedMembers(w http.ResponseWriter, r *http.Request) error {
	v, err := s.store.SharedMembers(r.Context(), r.PathValue("group"), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, v)
	return nil
}
func (s *Server) addSharedExpense(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		PayerID     string `json:"payer_id"`
		AmountCents int64  `json:"amount_cents"`
		Date        string `json:"date"`
		Category    string `json:"category"`
		Description string `json:"description"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	category, err := cleanText(in.Category, 60, "La categoría")
	if err != nil {
		return err
	}
	desc, err := cleanText(in.Description, 500, "La descripción")
	if err != nil {
		return err
	}
	if desc == "" {
		return badRequest("Añade una descripción.")
	}
	e := store.SharedExpense{ID: auth.NewID(), GroupID: r.PathValue("group"), PayerID: in.PayerID, CreatedBy: ident(r).user.ID, AmountCents: in.AmountCents, Date: in.Date, Category: category}
	// The creator's DEK survives wrapping-key rotation. Membership is checked before any read.
	e.DescriptionEnc = ident(r).seal().SealRecord(e.ID, "shared.description", desc)
	if err := s.store.AddSharedExpense(r.Context(), e); err != nil {
		return err
	}
	writeJSON(w, 201, map[string]string{"id": e.ID})
	return nil
}
func (s *Server) sharedExpenses(w http.ResponseWriter, r *http.Request) error {
	es, err := s.store.SharedExpenses(r.Context(), r.PathValue("group"), ident(r).user.ID, r.URL.Query().Get("start"), r.URL.Query().Get("end"))
	if err != nil {
		return err
	}
	type result struct {
		store.SharedExpense
		Description string `json:"description"`
	}
	out := []result{}
	for _, e := range es {
		u, err := s.store.User(r.Context(), e.CreatedBy)
		if err != nil {
			return err
		}
		seal, err := s.keys.Sealer(u.ID, u.DEKEnc)
		if err != nil {
			return err
		}
		desc, err := seal.OpenRecord(e.ID, "shared.description", e.DescriptionEnc)
		if err != nil {
			return err
		}
		out = append(out, result{e, desc})
	}
	writeJSON(w, 200, out)
	return nil
}

func (s *Server) updateSharedExpense(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		PayerID     string `json:"payer_id"`
		AmountCents int64  `json:"amount_cents"`
		Date        string `json:"date"`
		Category    string `json:"category"`
		Description string `json:"description"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	category, err := cleanText(in.Category, 60, "La categoría")
	if err != nil {
		return err
	}
	description, err := cleanText(in.Description, 500, "La descripción")
	if err != nil {
		return err
	}
	if description == "" {
		return badRequest("Añade una descripción.")
	}
	group, id, user := r.PathValue("group"), r.PathValue("expense"), ident(r).user.ID
	owner, previous, err := s.store.SharedExpenseOwner(r.Context(), group, user, id)
	if err != nil {
		return err
	}
	u, err := s.store.User(r.Context(), owner)
	if err != nil {
		return err
	}
	seal, err := s.keys.Sealer(u.ID, u.DEKEnc)
	if err != nil {
		return err
	}
	oldDescription, err := seal.OpenRecord(id, "shared.description", previous)
	if err != nil {
		return err
	}
	e := store.SharedExpense{ID: id, GroupID: group, CreatedBy: owner, PayerID: in.PayerID, AmountCents: in.AmountCents, Date: in.Date, Category: category, DescriptionEnc: seal.SealRecord(id, "shared.description", description)}
	if err := s.store.ChangeSharedExpense(r.Context(), group, user, id, &e, previous, oldDescription != description); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}

func (s *Server) deleteSharedExpense(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.ChangeSharedExpense(r.Context(), r.PathValue("group"), ident(r).user.ID, r.PathValue("expense"), nil, nil, false); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}

func (s *Server) sharedExpenseChanges(w http.ResponseWriter, r *http.Request) error {
	changes, err := s.store.SharedExpenseChanges(r.Context(), r.PathValue("group"), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, changes)
	return nil
}
func (s *Server) sharedSummary(w http.ResponseWriter, r *http.Request) error {
	cs, ps, err := s.store.SharedSummary(r.Context(), r.PathValue("group"), ident(r).user.ID, r.URL.Query().Get("start"), r.URL.Query().Get("end"))
	if err != nil {
		return err
	}
	cohorts, err := s.store.SharedCohorts(r.Context(), r.PathValue("group"), ident(r).user.ID, r.URL.Query().Get("start"), r.URL.Query().Get("end"))
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"contributions": cs, "payments": ps, "cohorts": cohorts})
	return nil
}
func (s *Server) closeShared(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Start            string                 `json:"start"`
		End              string                 `json:"end"`
		Expected         *[]shared.Contribution `json:"expected"`
		ExpectedPayments *[]shared.Payment      `json:"expected_payments"`
		ExpectedCohorts  *[]shared.Cohort       `json:"expected_cohorts"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if in.Expected == nil || in.ExpectedPayments == nil || in.ExpectedCohorts == nil {
		return badRequest("Actualiza y confirma el resumen antes de cerrar.")
	}
	id, err := s.store.CloseSharedPeriodPreviewChecked(r.Context(), r.PathValue("group"), ident(r).user.ID, in.Start, in.End, *in.Expected, *in.ExpectedPayments, *in.ExpectedCohorts)
	if err != nil {
		return err
	}
	writeJSON(w, 201, map[string]string{"id": id})
	return nil
}
func (s *Server) sharedClosures(w http.ResponseWriter, r *http.Request) error {
	cs, ps, err := s.store.SharedClosures(r.Context(), r.PathValue("group"), ident(r).user.ID)
	if err != nil {
		return err
	}
	snapshots, err := s.store.SharedSnapshots(r.Context(), r.PathValue("group"), ident(r).user.ID)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"closures": cs, "payments": ps, "contributions": snapshots})
	return nil
}
func (s *Server) recordSharedPayment(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Method string `json:"method"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	if err := s.store.RecordSharedPayment(r.Context(), r.PathValue("group"), ident(r).user.ID, r.PathValue("payment"), in.Method); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}

func (s *Server) declineShared(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.DeclineSharedInvite(r.Context(), r.PathValue("group"), ident(r).user.ID); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}

func (s *Server) leaveShared(w http.ResponseWriter, r *http.Request) error {
	if err := s.store.LeaveSharedGroup(r.Context(), r.PathValue("group"), ident(r).user.ID); err != nil {
		return err
	}
	writeJSON(w, 204, nil)
	return nil
}
