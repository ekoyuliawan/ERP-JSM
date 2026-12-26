package httpserver_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"
)

const newPassword = "kuda laut menari di pelabuhan"

type passwordRequest struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password"`
}

func (h hardenedInstance) changePassword(t *testing.T, cookie *http.Cookie, current, next string) response {
	t.Helper()
	return call(t, http.MethodPut, h.srv.URL+"/api/v1/me/password",
		passwordRequest{CurrentPassword: current, NewPassword: next}, cookie)
}

// refusedPassword is the field and message of a refused password change, which names one field.
func refusedPassword(t *testing.T, res response) (field, message string) {
	t.Helper()
	if res.status != http.StatusUnprocessableEntity || res.problemCode(t) != "VALIDATION_FAILED" {
		t.Fatalf("status %d body %s, want 422 VALIDATION_FAILED", res.status, res.body)
	}
	var problem struct {
		Errors []struct {
			Field   string `json:"field"`
			Message string `json:"message"`
		} `json:"errors"`
	}
	if err := json.Unmarshal(res.body, &problem); err != nil {
		t.Fatal(err)
	}
	if len(problem.Errors) != 1 {
		t.Fatalf("errors = %+v, want exactly one", problem.Errors)
	}
	return problem.Errors[0].Field, problem.Errors[0].Message
}

func TestChangingThePasswordEndsTheOtherSessionsAndKeepsThisOne(t *testing.T) {
	h := newHardenedInstance(t)
	here := h.sessionCookie(t)
	elsewhere := h.sessionCookie(t)

	res := h.changePassword(t, here, adminPassword, newPassword)

	if res.status != http.StatusNoContent {
		t.Fatalf("change status = %d, want 204; body %s", res.status, res.body)
	}
	if res := h.me(t, here); res.status != http.StatusOK {
		t.Errorf("this Session: status %d, want 200", res.status)
	}
	if res := h.me(t, elsewhere); res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Errorf("other Session: status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
	if res := h.login(t, adminPassword); res.status != http.StatusUnauthorized {
		t.Errorf("login with the old password: status %d, want 401", res.status)
	}
	if res := h.login(t, newPassword); res.status != http.StatusOK {
		t.Errorf("login with the new password: status %d body %s, want 200", res.status, res.body)
	}
}

func TestANewPasswordAgainstThePolicyIsRefusedOnItsFieldAndChangesNothing(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)

	for name, tc := range map[string]struct{ password, message string }{
		"too short":            {"sebelas-huf", "harus 12–128 karakter"},
		"too long":             {strings.Repeat("a1b2", 32) + "x", "harus 12–128 karakter"},
		"common":               {"passwordpassword", "terlalu umum dipakai"},
		"common, in capitals":  {"PasswordPassword", "terlalu umum dipakai"},
		"the email":            {"ADMIN@jsm.co.id", "tidak boleh sama dengan email atau nama"},
		"the name":             {"administrator jsm", "tidak boleh sama dengan email atau nama"},
		"the current password": {adminPassword, "harus berbeda dari password lama"},
	} {
		field, message := refusedPassword(t, h.changePassword(t, cookie, adminPassword, tc.password))
		if field != "new_password" || message != tc.message {
			t.Errorf("%s: %s %q, want new_password %q", name, field, message, tc.message)
		}
	}
	if res := h.login(t, adminPassword); res.status != http.StatusOK {
		t.Fatalf("login with the unchanged password: status %d, want 200", res.status)
	}
}

func TestAPasswordOf12Or128CharactersIsAccepted(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)
	// Characters, not bytes: each é is two bytes.
	shortest, longest := "dua belas é!", strings.Repeat("é ", 64)

	if res := h.changePassword(t, cookie, adminPassword, shortest); res.status != http.StatusNoContent {
		t.Fatalf("12 characters: status %d body %s, want 204", res.status, res.body)
	}
	if res := h.changePassword(t, cookie, shortest, longest); res.status != http.StatusNoContent {
		t.Fatalf("128 characters: status %d body %s, want 204", res.status, res.body)
	}
}

func TestAWrongCurrentPasswordCountsTowardsTheLoginLock(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)
	wrong := func() {
		t.Helper()
		field, message := refusedPassword(t, h.changePassword(t, cookie, "password-yang-salah", newPassword))
		if field != "current_password" || message != "password lama salah" {
			t.Fatalf("wrong current password: %s %q, want current_password \"password lama salah\"", field, message)
		}
	}
	for range 5 {
		wrong()
	}

	for name, current := range map[string]string{"right": adminPassword, "wrong": "password-yang-salah"} {
		field, message := refusedPassword(t, h.changePassword(t, cookie, current, newPassword))
		if field != "current_password" || !strings.Contains(message, "15 menit") {
			t.Errorf("%s password while locked: %s %q, want current_password naming 15 menit", name, field, message)
		}
	}
	if res := h.login(t, adminPassword); res.status != http.StatusUnauthorized {
		t.Errorf("login while locked: status %d, want 401", res.status)
	}
	if res := h.me(t, cookie); res.status != http.StatusOK {
		t.Errorf("the Session while locked: status %d, want 200", res.status)
	}

	h.clock.Advance(15 * time.Minute)
	if res := h.changePassword(t, cookie, adminPassword, newPassword); res.status != http.StatusNoContent {
		t.Fatalf("after the lock: status %d body %s, want 204", res.status, res.body)
	}
}

func TestLoginAndPasswordChangeShareOneFailureCounter(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)
	h.failLogins(t, 4)

	refusedPassword(t, h.changePassword(t, cookie, "password-yang-salah", newPassword))

	if res := h.login(t, adminPassword); res.status != http.StatusUnauthorized {
		t.Fatalf("login after 4 failed logins and 1 failed change: status %d, want 401 (locked)", res.status)
	}
}

func TestTheRightCurrentPasswordResetsTheFailureCounter(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)
	h.failLogins(t, 4)

	// The new password is refused, but the current one was right.
	refusedPassword(t, h.changePassword(t, cookie, adminPassword, "pendek"))
	h.failLogins(t, 4)

	if res := h.login(t, adminPassword); res.status != http.StatusOK {
		t.Fatalf("login: status %d, want 200 (not locked)", res.status)
	}
}

func TestAParallelBurstOfPasswordGuessesStopsAtTheLimit(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)
	const burst = 10

	answers := make(chan response, burst)
	var wg sync.WaitGroup
	for range burst {
		wg.Go(func() {
			answers <- h.changePassword(t, cookie, "password-yang-salah", newPassword)
		})
	}
	wg.Wait()
	close(answers)

	checked := 0
	for res := range answers {
		if _, message := refusedPassword(t, res); message == "password lama salah" {
			checked++
		}
	}
	if checked != 5 {
		t.Fatalf("%d guesses were checked, want 5 and the rest refused as locked", checked)
	}
}

func TestOfTwoPasswordChangesAtOnceFromTwoSessionsOnlyOneHappens(t *testing.T) {
	h := newHardenedInstance(t)
	cookies := []*http.Cookie{h.sessionCookie(t), h.sessionCookie(t)}

	statuses := make(chan int, len(cookies))
	var wg sync.WaitGroup
	for _, cookie := range cookies {
		wg.Go(func() {
			statuses <- h.changePassword(t, cookie, adminPassword, newPassword).status
		})
	}
	wg.Wait()
	close(statuses)

	// The first ends the other's Session, which may then neither change nor count a failure.
	answered := map[int]int{}
	for status := range statuses {
		answered[status]++
	}
	if answered[http.StatusNoContent] != 1 || answered[http.StatusUnauthorized] != 1 {
		t.Fatalf("statuses = %v, want one 204 and one 401", answered)
	}
}

func TestChangingThePasswordNeedsASession(t *testing.T) {
	h := newHardenedInstance(t)

	res := h.changePassword(t, &http.Cookie{Name: sessionCookie, Value: "token-karangan"}, adminPassword, newPassword)

	if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Fatalf("status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
}
