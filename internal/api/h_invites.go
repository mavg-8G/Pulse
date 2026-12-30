package api

import (
	"net/http"
	"time"

	"pulse/internal/admin"
)

func (s *Server) adminCreateInvite(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Email string `json:"email"`
	}
	if err := decode(w, r, &in); err != nil {
		return err
	}
	email, err := normEmail(in.Email)
	if err != nil {
		return err
	}
	code, id, err := admin.CreateInvite(r.Context(), s.store, s.keys, email, "user", 72*time.Hour)
	if err != nil {
		return err
	}
	s.audit(r, ident(r).user.ID, "invite_created", map[string]string{"invite_id": id})
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, map[string]string{"code": code, "email": email})
	return nil
}
