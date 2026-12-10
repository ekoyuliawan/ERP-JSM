// Package config reads runtime configuration from the environment. Nothing Instance-specific
// is hardcoded here (ADR 0002): identity and business rules live in the database.
package config

import (
	"errors"
	"os"
)

type Config struct {
	HTTPAddr    string
	DatabaseURL string
}

var ErrMissingDatabaseURL = errors.New("ERP_DATABASE_URL wajib diisi")

func Load() (Config, error) {
	cfg := Config{
		HTTPAddr:    getenv("ERP_HTTP_ADDR", ":8080"),
		DatabaseURL: os.Getenv("ERP_DATABASE_URL"),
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
