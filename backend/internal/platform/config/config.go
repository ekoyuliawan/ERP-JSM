// Package config reads runtime configuration from the environment. Nothing Instance-specific
// is hardcoded here (ADR 0002): identity and business rules live in the database.
package config

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	HTTPAddr    string
	DatabaseURL string
	// AppOrigin is the browser origin the SPA is served from, e.g. https://erp.pt.co.id
	// (the Vite dev server's origin in development). Only serve needs it.
	AppOrigin string
	// SecureCookies marks the Session cookie `Secure`. It defaults to true; only a plain-HTTP
	// setup that is not on localhost (browsers treat localhost as secure) needs it off.
	SecureCookies bool
}

var ErrMissingDatabaseURL = errors.New("ERP_DATABASE_URL wajib diisi")

func Load() (Config, error) {
	secure, err := strconv.ParseBool(getenv("ERP_SECURE_COOKIES", "true"))
	if err != nil {
		return Config{}, fmt.Errorf("ERP_SECURE_COOKIES harus true atau false: %w", err)
	}
	appOrigin := ""
	if raw := os.Getenv("ERP_APP_ORIGIN"); raw != "" {
		if appOrigin, err = canonicalOrigin(raw); err != nil {
			return Config{}, err
		}
	}
	cfg := Config{
		HTTPAddr:      getenv("ERP_HTTP_ADDR", ":8080"),
		DatabaseURL:   os.Getenv("ERP_DATABASE_URL"),
		AppOrigin:     appOrigin,
		SecureCookies: secure,
	}
	if cfg.DatabaseURL == "" {
		return Config{}, ErrMissingDatabaseURL
	}
	return cfg, nil
}

// canonicalOrigin writes an origin the way browsers serialize the Origin header (lowercase,
// no default port, no path), so it can be compared to that header byte for byte.
func canonicalOrigin(raw string) (string, error) {
	u, err := url.Parse(raw)
	invalid := fmt.Errorf("ERP_APP_ORIGIN harus berbentuk http(s)://host[:port] tanpa path, bukan %q", raw)
	if err != nil {
		return "", invalid
	}
	scheme := strings.ToLower(u.Scheme)
	if (scheme != "http" && scheme != "https") || u.Host == "" || u.User != nil ||
		(u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.Fragment != "" {
		return "", invalid
	}
	host, port := strings.ToLower(u.Hostname()), u.Port()
	if (scheme == "http" && port == "80") || (scheme == "https" && port == "443") {
		port = ""
	}
	if port != "" {
		host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	return scheme + "://" + host, nil
}

func getenv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}
