package api_test

import (
	"context"
	"strings"
	"testing"
)

func TestAdminCreatesRegistrationInvite(t *testing.T) {
	e := newEnv(t)
	adm := e.signup("admin@example.com")
	adm.makeAdmin()
	user := e.signup("user@example.com")
	guest := e.client()
	const path = "/api/admin/invites"
	const email = "invitee@example.com"
	body := map[string]string{"email": "Invitee@EXAMPLE.COM"}

	guest.must(401, "POST", path, body)
	user.stepUp()
	user.must(403, "POST", path, body)
	if r := adm.must(403, "POST", path, body); r.errCode() != "step_up_required" {
		t.Fatalf("se esperaba confirmación de identidad: %s", r.Raw)
	}
	adm.stepUp()
	adm.must(400, "POST", path, map[string]string{"email": "inválido"})
	adm.must(400, "POST", path, map[string]string{"email": email, "role": "admin"})

	r := adm.must(201, "POST", path, body)
	code := r.str("code")
	if !strings.HasPrefix(code, "PLS-") || r.str("email") != email || r.Headers.Get("Cache-Control") != "no-store" {
		t.Fatal("se esperaba un código PLS de un solo uso, vinculado al correo y sin caché")
	}

	register := func(address string, status int) {
		guest.must(status, "POST", "/api/auth/register", map[string]string{
			"email": address, "password": "una-clave-larga-y-segura", "invite_code": code,
		})
	}
	register("other@example.com", 400)
	register(email, 201)
	register(email, 400)
	invitee, err := e.st.UserByEmail(context.Background(), email)
	if err != nil {
		t.Fatal(err)
	}
	if invitee.Role != "user" {
		t.Fatalf("rol de la cuenta invitada: %q, se esperaba user", invitee.Role)
	}
}
