package config_test

import (
	"testing"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/config"
)

// The Origin check compares the browser's Origin header byte for byte, so the configured
// origin must be written exactly the way browsers serialize it.
func TestAppOriginIsWrittenTheWayBrowsersSendIt(t *testing.T) {
	t.Setenv("ERP_DATABASE_URL", "postgres://erp@localhost/erp")
	cases := map[string]string{
		"https://erp.pt.co.id":      "https://erp.pt.co.id",
		"https://ERP.pt.co.id/":     "https://erp.pt.co.id",
		"HTTPS://erp.pt.co.id:443":  "https://erp.pt.co.id",
		"http://localhost:80":       "http://localhost",
		"http://localhost:5173":     "http://localhost:5173",
		"http://[::1]:8080":         "http://[::1]:8080",
		"https://erp.pt.co.id:8443": "https://erp.pt.co.id:8443",
	}
	for raw, want := range cases {
		t.Setenv("ERP_APP_ORIGIN", raw)
		cfg, err := config.Load()
		if err != nil {
			t.Errorf("%q: %v", raw, err)
			continue
		}
		if cfg.AppOrigin != want {
			t.Errorf("%q became %q, want %q", raw, cfg.AppOrigin, want)
		}
	}
}

func TestAppOriginRejectsAnythingButSchemeHostAndPort(t *testing.T) {
	t.Setenv("ERP_DATABASE_URL", "postgres://erp@localhost/erp")
	for _, raw := range []string{
		"erp.pt.co.id",
		"ftp://erp.pt.co.id",
		"https://erp.pt.co.id/app",
		"https://erp.pt.co.id?x=1",
		"https://user@erp.pt.co.id",
	} {
		t.Setenv("ERP_APP_ORIGIN", raw)
		if _, err := config.Load(); err == nil {
			t.Errorf("%q was accepted as an app origin", raw)
		}
	}
}
