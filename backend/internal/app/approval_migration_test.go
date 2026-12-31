package app_test

import (
	"context"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"

	"github.com/ekoyuliawan/ERP-JSM/backend/db/migrations"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// beforeEveryApproval is the schema where the Faktur Penjualan alone takes an Approval.
const beforeEveryApproval = 80

// A document already there, of every kind and in every status, stays as it was and holds no
// Approval (#677). The documents are made by the application, then taken down to the older schema.
func TestMigratingApprovalsOntoExistingDocumentsOfEveryKindAndBack(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	in := newInstance(t)
	tables := []string{}
	for _, doc := range sourceDocuments {
		for i, status := range []string{"DRAFT", "SUBMITTED", "POSTED", "VOIDED"} {
			draft := doc.newDraft(t, in, date(time.March, 10+i))
			id := draft.ID
			step := func(run func(finance.DocumentRef) error) {
				t.Helper()
				current := doc.read(t, in, id)
				if err := run(ref(doc, id, current.Version)); err != nil {
					t.Fatalf("%s to %s: %v", doc.name, status, err)
				}
			}
			submit := func(r finance.DocumentRef) error { return in.Finance.SubmitDocument(ctx, in.By(), r) }
			post := func(r finance.DocumentRef) error { return in.Finance.PostDocument(ctx, in.By(), r) }
			switch status {
			case "SUBMITTED":
				step(submit)
			case "POSTED":
				step(submit)
				step(post)
			case "VOIDED":
				step(submit)
				step(post)
				step(func(r finance.DocumentRef) error {
					return in.Finance.VoidDocument(ctx, in.By(), r, finance.DocumentVoid{Date: date(time.April, 2), Reason: "Uji"})
				})
			}
		}
		if !slices.Contains(tables, doc.table) {
			tables = append(tables, doc.table)
		}
	}

	sqlDB := stdlib.OpenDBFromPool(in.Pool)
	t.Cleanup(func() { _ = sqlDB.Close() })
	provider, err := goose.NewProvider(goose.DialectPostgres, sqlDB, migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	documents := func() []string {
		var all []string
		for _, table := range tables {
			rows, err := in.Pool.Query(ctx, "SELECT id, status, version, number FROM "+table+" ORDER BY id")
			if err != nil {
				t.Fatalf("read %s: %v", table, err)
			}
			var (
				id      uuid.UUID
				status  string
				version int
				number  *string
			)
			for rows.Next() {
				if err := rows.Scan(&id, &status, &version, &number); err != nil {
					t.Fatalf("scan %s: %v", table, err)
				}
				named := ""
				if number != nil {
					named = *number
				}
				all = append(all, fmt.Sprintf("%s %s %s %d %s", table, id, status, version, named))
			}
			if err := rows.Err(); err != nil {
				t.Fatalf("read %s: %v", table, err)
			}
		}
		return all
	}
	want := documents()

	if _, err := provider.DownTo(ctx, beforeEveryApproval); err != nil {
		t.Fatalf("migrate down: %v", err)
	}
	if got := documents(); !slices.Equal(got, want) {
		t.Errorf("documents after down = %q, want %q", got, want)
	}
	if _, err := provider.Up(ctx); err != nil {
		t.Fatalf("migrate up over the existing documents: %v", err)
	}
	if got := documents(); !slices.Equal(got, want) {
		t.Errorf("documents after up = %q, want %q", got, want)
	}
}
