package httpserver_test

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/app"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/httpserver"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

var spa = fstest.MapFS{
	"index.html":     {Data: []byte("<!doctype html><title>ERP-JSM</title>")},
	"assets/app.js":  {Data: []byte("console.log('app')")},
	"assets/app.css": {Data: []byte("body{margin:0}")},
	"assets/app.svg": {Data: []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`)},
	"favicon.svg":    {Data: []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`)},
}

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// appOrigin is the origin the test server is configured with; call sends it on every
// request, like a browser on the real origin would.
const appOrigin = "https://erp.test"

func depsFor(pool *pgxpool.Pool, now func() time.Time, secureCookies bool) httpserver.Deps {
	modules, err := app.New(pool, now)
	if err != nil {
		panic(err) // A registration app.New refuses is a bug in app, not a test failure.
	}
	return depsWith(pool, modules, secureCookies)
}

// depsWith serves modules already assembled on pool, such as an apptest Instance's, so the
// server runs the very modules (and clock) the test set up.
func depsWith(pool *pgxpool.Pool, modules app.Modules, secureCookies bool) httpserver.Deps {
	return httpserver.Deps{
		API: httpapi.Config{
			Database:      db.NewHealthChecker(pool),
			Modules:       modules,
			SecureCookies: secureCookies,
		},
		AppOrigin: appOrigin,
		Web:       spa,
	}
}

func newServer(t *testing.T, pool *pgxpool.Pool) *httptest.Server {
	t.Helper()
	return newServerWithDeps(t, depsFor(pool, time.Now, true))
}

func newServerWithDeps(t *testing.T, deps httpserver.Deps) *httptest.Server {
	t.Helper()
	handler, err := httpserver.NewRouter(deps)
	if err != nil {
		t.Fatalf("build router: %v", err)
	}
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return srv
}

func get(t *testing.T, url string) (status int, body string) {
	t.Helper()
	status, _, body = getWithContentType(t, url)
	return status, body
}

func getWithContentType(t *testing.T, url string) (status int, contentType, body string) {
	t.Helper()
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, url, nil)
	if err != nil {
		t.Fatal(err)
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
	return res.StatusCode, res.Header.Get("Content-Type"), string(raw)
}

type health struct {
	Status   string `json:"status"`
	Database string `json:"database"`
}

func decodeHealth(t *testing.T, body string) health {
	t.Helper()
	var h health
	if err := json.Unmarshal([]byte(body), &h); err != nil {
		t.Fatalf("decode health %q: %v", body, err)
	}
	return h
}

func TestHealthzReportsOKWhenDatabaseReachable(t *testing.T) {
	t.Parallel()
	srv := newServer(t, testdb.New(t))

	status, body := get(t, srv.URL+"/healthz")

	if status != http.StatusOK {
		t.Fatalf("status = %d, want 200; body %s", status, body)
	}
	if got := decodeHealth(t, body); got != (health{Status: "ok", Database: "ok"}) {
		t.Fatalf("health = %+v", got)
	}
}

// unreachableDB is a lazily-connecting pool pointed at a closed port; routes that never
// touch the database use it so they don't need a container.
func unreachableDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool, err := db.Open(context.Background(), "postgres://erp:erp@127.0.0.1:1/erp?sslmode=disable&connect_timeout=1")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestHealthzReportsUnavailableWhenDatabaseUnreachable(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	status, body := get(t, srv.URL+"/healthz")

	if status != http.StatusServiceUnavailable {
		t.Fatalf("status = %d, want 503; body %s", status, body)
	}
	if got := decodeHealth(t, body); got != (health{Status: "ok", Database: "unavailable"}) {
		t.Fatalf("health = %+v", got)
	}
}

func TestServesSPAFromSameOrigin(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	cases := []struct {
		path, wantBody string
	}{
		{"/", "<title>ERP-JSM</title>"},
		{"/assets/app.js", "console.log('app')"},
		{"/settings/company", "<title>ERP-JSM</title>"},
	}
	for _, tc := range cases {
		status, body := get(t, srv.URL+tc.path)
		if status != http.StatusOK || !strings.Contains(body, tc.wantBody) {
			t.Errorf("GET %s = %d %q, want 200 containing %q", tc.path, status, body, tc.wantBody)
		}
	}
}

func TestUnknownAPIPathIsNotFoundInsteadOfSPA(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	status, contentType, body := getWithContentType(t, srv.URL+"/api/v1/does-not-exist")

	if status != http.StatusNotFound {
		t.Fatalf("status = %d, want 404", status)
	}
	if strings.Contains(body, "<title>ERP-JSM</title>") {
		t.Fatalf("unknown API path must not fall back to the SPA")
	}
	if contentType != "application/problem+json" {
		t.Fatalf("content-type = %q, want application/problem+json", contentType)
	}
	var problem struct {
		Status int    `json:"status"`
		Code   string `json:"code"`
		Title  string `json:"title"`
	}
	if err := json.Unmarshal([]byte(body), &problem); err != nil {
		t.Fatalf("decode problem %q: %v", body, err)
	}
	if problem.Status != http.StatusNotFound || problem.Code != "NOT_FOUND" || problem.Title == "" {
		t.Fatalf("problem = %+v, want status 404, code NOT_FOUND and a title", problem)
	}
}

// fetchRaw sends the request without the transport's transparent gzip, so the test sees the
// bytes and headers a browser would receive. header holds name, value pairs.
func fetchRaw(t *testing.T, url string, header ...string) (status int, answered http.Header, body []byte) {
	t.Helper()
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	transport := &http.Transport{DisableCompression: true}
	t.Cleanup(transport.CloseIdleConnections)
	res, err := transport.RoundTrip(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	body, err = io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, res.Header, body
}

func gunzip(t *testing.T, compressed []byte) string {
	t.Helper()
	zr, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		t.Fatalf("not a gzip stream: %v", err)
	}
	raw, err := io.ReadAll(zr)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestApplicationFilesAreGzippedOnlyWhenAsked(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	cases := []struct{ path, file string }{
		{"/", "index.html"},
		{"/settings/company", "index.html"},
		{"/assets/app.js", "assets/app.js"},
		{"/assets/app.css", "assets/app.css"},
		{"/assets/app.svg", "assets/app.svg"},
		{"/favicon.svg", "favicon.svg"},
	}
	for _, tc := range cases {
		want := string(spa[tc.file].Data)

		_, header, body := fetchRaw(t, srv.URL+tc.path, "Accept-Encoding", "gzip")
		if got := header.Get("Content-Encoding"); got != "gzip" {
			t.Errorf("GET %s asking gzip: Content-Encoding = %q, want gzip", tc.path, got)
		} else if got := gunzip(t, body); got != want {
			t.Errorf("GET %s gunzipped = %q, want %q", tc.path, got, want)
		}
		if got := header.Get("Vary"); got != "Accept-Encoding" {
			t.Errorf("GET %s asking gzip: Vary = %q, want Accept-Encoding", tc.path, got)
		}

		_, header, body = fetchRaw(t, srv.URL+tc.path)
		if got := header.Get("Content-Encoding"); got != "" || string(body) != want {
			t.Errorf("GET %s without Accept-Encoding = %q (Content-Encoding %q), want the plain file", tc.path, body, got)
		}
		// A shared cache must not hand the plain copy and the gzip copy to each other's readers.
		if got := header.Get("Vary"); got != "Accept-Encoding" {
			t.Errorf("GET %s without Accept-Encoding: Vary = %q, want Accept-Encoding", tc.path, got)
		}
	}
}

// A byte range of the plain file, gzipped, is neither the range nor a readable stream, so a
// range request gets the whole file.
func TestRangeRequestGetsTheWholeFile(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	status, _, body := fetchRaw(t, srv.URL+"/assets/app.js", "Accept-Encoding", "gzip", "Range", "bytes=0-3")

	if status != http.StatusOK {
		t.Fatalf("status = %d, want 200", status)
	}
	if got, want := gunzip(t, body), string(spa["assets/app.js"].Data); got != want {
		t.Fatalf("body = %q, want %q", got, want)
	}
}

func TestOnlyHashedAssetsAreCachedForLong(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	cases := []struct{ path, want string }{
		{"/assets/app.js", "public, max-age=31536000, immutable"},
		{"/assets/app.css", "public, max-age=31536000, immutable"},
		{"/", "no-cache"},
		{"/settings/company", "no-cache"},
		{"/favicon.svg", "no-cache"},
	}
	for _, tc := range cases {
		_, header, _ := fetchRaw(t, srv.URL+tc.path)
		if got := header.Get("Cache-Control"); got != tc.want {
			t.Errorf("GET %s: Cache-Control = %q, want %q", tc.path, got, tc.want)
		}
	}
}

// After a new version is deployed, an open page asks for the old hashed files. index.html
// there would arrive as JavaScript and could be kept for a year.
func TestMissingAssetIsNotFoundInsteadOfSPA(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	for _, path := range []string{"/assets/gone-abc123.js", "/assets/", "/assets/sub/gone.css"} {
		status, header, body := fetchRaw(t, srv.URL+path)
		if status != http.StatusNotFound || strings.Contains(string(body), "<title>ERP-JSM</title>") {
			t.Errorf("GET %s = %d %q, want 404 without the SPA", path, status, body)
		}
		if got := header.Get("Cache-Control"); got != "no-cache" {
			t.Errorf("GET %s: Cache-Control = %q, want no-cache", path, got)
		}
	}
}

func TestAPIAnswersAreNotCompressed(t *testing.T) {
	srv := newServer(t, unreachableDB(t))

	for _, path := range []string{"/api/v1/does-not-exist", "/api/v1/me", "/healthz"} {
		_, header, body := fetchRaw(t, srv.URL+path, "Accept-Encoding", "gzip")
		if got := header.Get("Content-Encoding"); got != "" {
			t.Errorf("GET %s: Content-Encoding = %q, want none", path, got)
		}
		if !json.Valid(body) {
			t.Errorf("GET %s = %q, want plain JSON", path, body)
		}
	}
}
