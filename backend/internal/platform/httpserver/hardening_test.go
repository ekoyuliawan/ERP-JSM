package httpserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app/apptest"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

// fakeClock lets expiry and lockout tests move time forward without sleeping.
type fakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func newFakeClock() *fakeClock {
	return &fakeClock{now: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)}
}

func (c *fakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *fakeClock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

type hardenedInstance struct {
	srv   *httptest.Server
	clock *fakeClock
	core  core.Service
}

func newHardenedInstance(t *testing.T) hardenedInstance {
	t.Helper()
	clock := newFakeClock()
	deps := depsFor(apptest.Provisioned(t, apptest.WithClock(clock.Now)).Pool, clock.Now, true)
	return hardenedInstance{
		srv:   newServerWithDeps(t, deps),
		clock: clock,
		core:  deps.API.Modules.Core,
	}
}

func (h hardenedInstance) login(t *testing.T, password string) response {
	t.Helper()
	return call(t, http.MethodPost, h.srv.URL+"/api/v1/auth/login", loginRequest{Email: adminEmail, Password: password})
}

func (h hardenedInstance) failLogins(t *testing.T, n int) {
	t.Helper()
	for i := range n {
		if res := h.login(t, "password-yang-salah"); res.status != http.StatusUnauthorized {
			t.Fatalf("failed login %d: status %d, want 401", i+1, res.status)
		}
	}
}

func TestFifthConsecutiveFailureLocksTheUserWithTheSameGenericAnswer(t *testing.T) {
	h := newHardenedInstance(t)
	wrongPassword := h.login(t, "password-yang-salah")
	h.failLogins(t, 4)

	res := h.login(t, adminPassword)

	if res.status != http.StatusUnauthorized || res.problemCode(t) != "INVALID_CREDENTIALS" {
		t.Fatalf("correct password while locked: status %d body %s, want 401 INVALID_CREDENTIALS", res.status, res.body)
	}
	if !bytes.Equal(res.body, wrongPassword.body) {
		t.Fatalf("a locked User must be answered exactly like a wrong password:\nlocked: %s\nwrong:  %s", res.body, wrongPassword.body)
	}

	h.clock.Advance(15*time.Minute - time.Second)
	if res := h.login(t, adminPassword); res.status != http.StatusUnauthorized {
		t.Fatalf("one second before the lock ends: status %d, want 401", res.status)
	}
}

func TestLockLiftsAfterFifteenMinutesWithTheCounterReset(t *testing.T) {
	h := newHardenedInstance(t)
	h.failLogins(t, 5)

	h.clock.Advance(15 * time.Minute)
	if res := h.login(t, adminPassword); res.status != http.StatusOK {
		t.Fatalf("login after the lock: status %d body %s, want 200", res.status, res.body)
	}

	h.failLogins(t, 4)
	if res := h.login(t, adminPassword); res.status != http.StatusOK {
		t.Fatalf("4 failures after the lock must not lock again: status %d, want 200", res.status)
	}
}

func TestSuccessfulLoginResetsTheFailureCounter(t *testing.T) {
	h := newHardenedInstance(t)

	for round := range 2 {
		h.failLogins(t, 4)
		if res := h.login(t, adminPassword); res.status != http.StatusOK {
			t.Fatalf("round %d: login after 4 failures: status %d, want 200 (counter must reset on success)", round+1, res.status)
		}
	}
}

func (h hardenedInstance) me(t *testing.T, cookie *http.Cookie) response {
	t.Helper()
	return call(t, http.MethodGet, h.srv.URL+"/api/v1/me", nil, cookie)
}

func (h hardenedInstance) sessionCookie(t *testing.T) *http.Cookie {
	t.Helper()
	res := h.login(t, adminPassword)
	if res.status != http.StatusOK {
		t.Fatalf("login status = %d, want 200; body %s", res.status, res.body)
	}
	return res.cookie(t, sessionCookie)
}

func TestSessionIdleForMoreThanEightHoursIsRejected(t *testing.T) {
	h := newHardenedInstance(t)
	idleExactlyEightHours := h.sessionCookie(t)
	idleLonger := h.sessionCookie(t)

	h.clock.Advance(8 * time.Hour)
	if res := h.me(t, idleExactlyEightHours); res.status != http.StatusOK {
		t.Fatalf("after exactly 8h idle: status %d, want 200 (only more than 8h is rejected)", res.status)
	}

	h.clock.Advance(time.Second)
	res := h.me(t, idleLonger)

	if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Fatalf("after 8h 1s idle: status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
}

func TestAuthenticatedRequestsKeepTheSessionAliveUntilTheSevenDayLimit(t *testing.T) {
	h := newHardenedInstance(t)
	cookie := h.sessionCookie(t)

	// A request every 7 hours never lets the Session go idle for 8 hours, so only the
	// absolute limit can end it: 23 × 7h = 161h is still inside 7 days (168h), 24 × 7h is not.
	for i := 1; i <= 23; i++ {
		h.clock.Advance(7 * time.Hour)
		if res := h.me(t, cookie); res.status != http.StatusOK {
			t.Fatalf("request %d, %v after login: status %d, want 200 (activity must slide the idle limit)",
				i, time.Duration(i)*7*time.Hour, res.status)
		}
	}

	h.clock.Advance(7 * time.Hour)
	res := h.me(t, cookie)

	if res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
		t.Fatalf("after 7 days: status %d body %s, want 401 UNAUTHENTICATED", res.status, res.body)
	}
}

func TestDeactivatingAUserEndsAllTheirSessionsAndBlocksLogin(t *testing.T) {
	h := newHardenedInstance(t)
	res := h.login(t, adminPassword)
	if res.status != http.StatusOK {
		t.Fatalf("login status = %d, want 200", res.status)
	}
	var admin me
	if err := json.Unmarshal(res.body, &admin); err != nil {
		t.Fatal(err)
	}
	laptop := res.cookie(t, sessionCookie)
	phone := h.sessionCookie(t)
	wrongPassword := h.login(t, "password-yang-salah")

	if err := h.core.DeactivateUser(context.Background(), uuid.MustParse(admin.ID)); err != nil {
		t.Fatalf("deactivate: %v", err)
	}
	if err := h.core.DeactivateUser(context.Background(), uuid.New()); !errors.Is(err, core.ErrUserNotFound) {
		t.Fatalf("deactivating an unknown User: error %v, want ErrUserNotFound", err)
	}

	for name, cookie := range map[string]*http.Cookie{"laptop": laptop, "phone": phone} {
		if res := h.me(t, cookie); res.status != http.StatusUnauthorized || res.problemCode(t) != "UNAUTHENTICATED" {
			t.Errorf("%s session after deactivation: status %d body %s, want 401 UNAUTHENTICATED", name, res.status, res.body)
		}
	}
	res = h.login(t, adminPassword)
	if res.status != http.StatusUnauthorized || !bytes.Equal(res.body, wrongPassword.body) {
		t.Fatalf("login of a deactivated User: status %d body %s, want the generic wrong-password answer", res.status, res.body)
	}
}

func send(t *testing.T, method, url string, origin *string) response {
	t.Helper()
	req, err := http.NewRequestWithContext(context.Background(), method, url, http.NoBody)
	if err != nil {
		t.Fatal(err)
	}
	if origin != nil {
		req.Header.Set("Origin", *origin)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return response{status: res.StatusCode, header: res.Header, body: raw}
}

func TestStateChangingRequestsMustComeFromTheAppOrigin(t *testing.T) {
	in := newInstance(t)
	srv := in.srv
	foreign, opaque, uppercaseScheme := "https://jahat.example", "null", "HTTPS://erp.test"

	cases := []struct {
		name   string
		method string
		path   string
		origin *string
	}{
		{"POST without Origin", http.MethodPost, "/api/v1/auth/login", nil},
		{"POST from a foreign origin", http.MethodPost, "/api/v1/auth/login", &foreign},
		{"POST from an opaque origin", http.MethodPost, "/api/v1/auth/logout", &opaque},
		{"POST with a look-alike origin", http.MethodPost, "/api/v1/auth/login", &uppercaseScheme},
		{"PUT without Origin", http.MethodPut, "/api/v1/me", nil},
		{"DELETE from a foreign origin", http.MethodDelete, "/api/v1/me", &foreign},
	}
	for _, tc := range cases {
		res := send(t, tc.method, srv.URL+tc.path, tc.origin)
		if res.status != http.StatusForbidden || res.problemCode(t) != "ORIGIN_REJECTED" {
			t.Errorf("%s: status %d body %s, want 403 ORIGIN_REJECTED", tc.name, res.status, res.body)
		}
	}
}

func TestSafeRequestsNeedNoOrigin(t *testing.T) {
	in := newInstance(t)
	srv := in.srv

	if res := send(t, http.MethodGet, srv.URL+"/healthz", nil); res.status != http.StatusOK {
		t.Errorf("GET /healthz without Origin: status %d, want 200", res.status)
	}
	if res := send(t, http.MethodGet, srv.URL+"/api/v1/me", nil); res.status != http.StatusUnauthorized {
		t.Errorf("GET /api/v1/me without Origin or Session: status %d, want 401 (not an Origin rejection)", res.status)
	}
	if res := send(t, http.MethodHead, srv.URL+"/", nil); res.status != http.StatusOK {
		t.Errorf("HEAD / without Origin: status %d, want 200", res.status)
	}
}

func TestAParallelBurstOfGuessesLocksTheUserWithoutErrors(t *testing.T) {
	h := newHardenedInstance(t)
	const burst = 10

	statuses := make(chan int, burst)
	var wg sync.WaitGroup
	for range burst {
		wg.Go(func() {
			statuses <- h.login(t, "password-yang-salah").status
		})
	}
	wg.Wait()
	close(statuses)
	for status := range statuses {
		if status != http.StatusUnauthorized {
			t.Fatalf("a guess in a parallel burst answered %d, want 401", status)
		}
	}

	if res := h.login(t, adminPassword); res.status != http.StatusUnauthorized {
		t.Fatalf("correct password right after the burst: status %d, want 401 (locked)", res.status)
	}
}
