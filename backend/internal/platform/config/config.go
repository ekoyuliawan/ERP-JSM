// Package config reads runtime configuration from the environment. Nothing Instance-specific
// is hardcoded here (ADR 0002): identity and business rules live in the database.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
)

type Config struct {
	HTTPAddr    string
	DatabaseURL string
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
	cfg := Config{
		HTTPAddr:      getenv("ERP_HTTP_ADDR", ":8080"),
		DatabaseURL:   os.Getenv("ERP_DATABASE_URL"),
		SecureCookies: secure,
	}
	if cfg.DatabaseURL == "" {
		return Config{}, ErrMissingDatabaseURL
	}
	return cfg, nil
}

func getenv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}
