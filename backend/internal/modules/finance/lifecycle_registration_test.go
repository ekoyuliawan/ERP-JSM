package finance_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// testDocument is the kind of the Source Documents these tests register: finance's lifecycle is
// tested through a document of its own kind, not one disguised as another module's.
const testDocument finance.JournalSourceType = "TEST_DOCUMENT"

// completeDocument is a registration with every part; registering it touches no database.
func completeDocument(t finance.JournalSourceType) finance.SourceDocument {
	write := func(context.Context, pgx.Tx, finance.DocumentWrite) (int64, error) { return 1, nil }
	return finance.SourceDocument{
		Type: t, Label: "Dokumen Uji", Sequence: core.DocumentTypeSalesInvoice, ErrNotFound: core.NotFound("dokumen uji tidak ditemukan"),
		Lock: func(context.Context, pgx.Tx, uuid.UUID) (finance.LockedDocument, error) {
			return finance.LockedDocument{}, nil
		},
		Check: func(context.Context, pgx.Tx, uuid.UUID, finance.CheckStage) (finance.DocumentCheck, error) {
			return finance.DocumentCheck{}, nil
		},
		MarkSubmitted: write,
		MarkDraft:     func(context.Context, pgx.Tx, finance.ReturnedWrite) (int64, error) { return 1, nil },
		MarkPosted:    func(context.Context, pgx.Tx, finance.PostedWrite) (int64, error) { return 1, nil },
		MarkVoided:    func(context.Context, pgx.Tx, finance.VoidedWrite) (int64, error) { return 1, nil },
		MarkApproved:  write,
		Delete:        write,
		CountDated: func(context.Context, pgx.Tx, finance.DocumentStatus, time.Time, time.Time) (int64, error) {
			return 0, nil
		},
	}
}

func noReceivables(context.Context, pgx.Tx, time.Time) ([]finance.CustomerReceivable, error) {
	return nil, nil
}

func TestFinanceIsNotAssembledWithoutTheReceivableSubledgerOfAnotherModule(t *testing.T) {
	_, err := finance.New(nil, nil, time.Now, nil, noTermReferenced, noVATDocuments)

	if err == nil || !strings.Contains(err.Error(), "missing receivable subledger") {
		t.Errorf("err = %v, want a refusal for a missing receivable subledger", err)
	}
}

func noTermReferenced(context.Context, pgx.Tx, uuid.UUID) (bool, error) {
	return false, nil
}

func TestFinanceIsNotAssembledWithoutTheCheckOfPaymentTermReferences(t *testing.T) {
	_, err := finance.New(nil, nil, time.Now, noReceivables, nil, noVATDocuments)

	if err == nil || !strings.Contains(err.Error(), "missing the check of Payment Term references") {
		t.Errorf("err = %v, want a refusal for a missing check of Payment Term references", err)
	}
}

func noVATDocuments(context.Context, pgx.Tx, finance.ReportRange) ([]finance.VATDocument, error) {
	return nil, nil
}

func TestFinanceIsNotAssembledWithoutTheSourceOfDocumentsWithPPN(t *testing.T) {
	_, err := finance.New(nil, nil, time.Now, noReceivables, noTermReferenced, nil)

	if err == nil || !strings.Contains(err.Error(), "missing the source of documents with PPN") {
		t.Errorf("err = %v, want a refusal for a missing source of documents with PPN", err)
	}
}

// adapter is a DocumentAdapter building d whatever finance it is given.
func adapter(d finance.SourceDocument) finance.DocumentAdapter {
	return func(finance.Service) finance.SourceDocument { return d }
}

func TestSourceDocumentsRegisterOnlyWholeAndOncePerType(t *testing.T) {
	without := func(change func(d *finance.SourceDocument)) finance.SourceDocument {
		d := completeDocument(testDocument)
		change(&d)
		return d
	}
	for _, tc := range []struct {
		name      string
		documents []finance.SourceDocument
		refusal   string // empty when the registration is accepted
	}{
		{"a whole document", []finance.SourceDocument{completeDocument(testDocument)}, ""},
		{"no Check", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Check = nil })}, "missing Check"},
		{"no status write", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.MarkVoided = nil })}, "missing MarkVoided"},
		{"no Approval write", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.MarkApproved = nil })}, "missing MarkApproved"},
		{"no Lock", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Lock = nil })}, "missing Lock"},
		{"no Delete", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Delete = nil })}, "missing Delete"},
		{"no Document Sequence", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Sequence = "" })}, "missing Sequence"},
		{"no not-found error", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.ErrNotFound = nil })}, "missing ErrNotFound"},
		{"no label", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Label = "" })}, "missing Label"},
		{"a not-found error of its own", []finance.SourceDocument{without(func(d *finance.SourceDocument) {
			d.ErrNotFound = errors.New("dokumen uji tidak ditemukan")
		})}, "ErrNotFound does not wrap core.ErrNotFound"},
		{"no type", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.Type = "" })}, "missing Type"},
		{"no count by status", []finance.SourceDocument{without(func(d *finance.SourceDocument) { d.CountDated = nil })}, "missing CountDated"},
		{"a control account", []finance.SourceDocument{without(func(d *finance.SourceDocument) {
			d.ControlAccounts = []finance.AccountMappingCode{finance.AccountMappingARTrade}
		})}, ""},
		{"a mapping that is no control account", []finance.SourceDocument{without(func(d *finance.SourceDocument) {
			d.ControlAccounts = []finance.AccountMappingCode{finance.AccountMappingPPNOut}
		})}, "PPN_OUT is not a control account"},
		{"numbering per scope under a template", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) {
				d.ScopedSequence = &core.SequenceTemplate{Format: "TD/{kode}/{YYYY}/{SEQ:4}", ResetRule: core.ResetYearly}
			}),
		}, ""},
		{"numbering per scope with an empty template", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) { d.ScopedSequence = &core.SequenceTemplate{} }),
		}, "ScopedSequence"},
		{"a template that never counts", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) {
				d.ScopedSequence = &core.SequenceTemplate{Format: "TD/{kode}", ResetRule: core.ResetNever}
			}),
		}, "ScopedSequence"},
		{"a template counting twice", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) {
				d.ScopedSequence = &core.SequenceTemplate{Format: "TD/{kode}/{SEQ:2}/{SEQ:4}", ResetRule: core.ResetYearly}
			}),
		}, "ScopedSequence"},
		{"a template resetting by no known rule", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) {
				d.ScopedSequence = &core.SequenceTemplate{Format: "TD/{kode}/{SEQ:4}", ResetRule: "WEEKLY"}
			}),
		}, "reset rule"},
		{"a template without the scope's code", []finance.SourceDocument{
			without(func(d *finance.SourceDocument) {
				d.ScopedSequence = &core.SequenceTemplate{Format: "TD/{YYYY}/{SEQ:4}", ResetRule: core.ResetYearly}
			}),
		}, "ScopedSequence"},
		{"one type twice", []finance.SourceDocument{
			completeDocument(testDocument), completeDocument(testDocument),
		}, "registered twice"},
		{"the Manual Journal again", []finance.SourceDocument{completeDocument(finance.JournalSourceManualJournal)}, "registered twice"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			adapters := make([]finance.DocumentAdapter, 0, len(tc.documents))
			for _, d := range tc.documents {
				adapters = append(adapters, adapter(d))
			}
			_, err := finance.New(nil, nil, time.Now, noReceivables, noTermReferenced, noVATDocuments, adapters...)
			switch {
			case tc.refusal == "" && err != nil:
				t.Errorf("refused: %v", err)
			case tc.refusal != "" && (err == nil || !strings.Contains(err.Error(), tc.refusal)):
				t.Errorf("err = %v, want a refusal for %q", err, tc.refusal)
			}
		})
	}
}
