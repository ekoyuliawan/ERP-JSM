package db_test

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/testdb"
)

func TestMain(m *testing.M) {
	os.Exit(testdb.Main(m))
}

// Stores read NUMERIC straight into decimals, so both the application's pool and the test
// databases' pools must carry the decimal codec.
func TestPoolsReadNumericAsDecimal(t *testing.T) {
	testPool := testdb.New(t)
	appPool, err := db.Open(t.Context(), testPool.Config().ConnString())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(appPool.Close)

	for name, pool := range map[string]*pgxpool.Pool{"test database": testPool, "application": appPool} {
		t.Run(name, func(t *testing.T) {
			var value any
			if err := pool.QueryRow(t.Context(), "SELECT 1234.5000::numeric(20,4)").Scan(&value); err != nil {
				t.Fatal(err)
			}
			got, ok := value.(decimal.Decimal)
			if !ok || !got.Equal(decimal.RequireFromString("1234.5")) {
				t.Fatalf("numeric read as %T %v, want decimal.Decimal 1234.5", value, value)
			}

			var null decimal.NullDecimal
			if err := pool.QueryRow(t.Context(), "SELECT NULL::numeric").Scan(&null); err != nil {
				t.Fatal(err)
			}
			if null.Valid {
				t.Fatalf("NULL numeric read as %v, want an invalid NullDecimal", null.Decimal)
			}

			var bad decimal.Decimal
			if err := pool.QueryRow(t.Context(), "SELECT 'NaN'::numeric").Scan(&bad); err == nil {
				t.Fatalf("NaN numeric read as %v, want an error", bad)
			}
		})
	}
}
