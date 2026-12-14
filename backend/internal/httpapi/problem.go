package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales"
)

const problemContentType = "application/problem+json"

// WriteProblem writes an RFC 9457 error body. Every API error path goes through here so
// the frontend can rely on `code` instead of parsing messages (coding-standards.md §2a).
func WriteProblem(w http.ResponseWriter, status int, code gen.ErrorCode, detail string) {
	problem := newProblem(status, code)
	if detail != "" {
		problem.Detail = &detail
	}
	writeProblemBody(w, problem)
}

func newProblem(status int, code gen.ErrorCode) gen.Problem {
	return gen.Problem{Type: "about:blank", Title: http.StatusText(status), Status: status, Code: code}
}

func writeProblemBody(w http.ResponseWriter, problem gen.Problem) {
	w.Header().Set("Content-Type", problemContentType)
	w.WriteHeader(problem.Status)
	if err := json.NewEncoder(w).Encode(problem); err != nil {
		slog.Error("write problem response", "error", err)
	}
}

// writeValidationProblem names every invalid field by its request field name, so the
// client can show each message next to the input it belongs to.
func writeValidationProblem(w http.ResponseWriter, invalid *core.ValidationError) {
	fields := make([]gen.FieldError, 0, len(invalid.Fields))
	for _, f := range invalid.Fields {
		fields = append(fields, gen.FieldError{Field: f.Field, Message: f.Message})
	}
	problem := newProblem(http.StatusUnprocessableEntity, gen.ErrorCodeValidationFailed)
	problem.Errors = &fields
	writeProblemBody(w, problem)
}

// writePostingProblem answers a document the Posting Engine rejected: every violation next to
// the field it names, with its own code when it breaks a coded rule, and the code of the first
// such violation as the response code (VALIDATION_FAILED when none has one).
func writePostingProblem(w http.ResponseWriter, rejected *finance.PostingRejectedError) {
	fields := make([]gen.FieldError, 0, len(rejected.Violations))
	code := gen.ErrorCodeValidationFailed
	coded := false
	for _, v := range rejected.Violations {
		field := gen.FieldError{Field: v.Field, Message: v.Message}
		if v.Code != "" {
			violated := gen.ErrorCode(v.Code)
			field.Code = &violated
			if !coded {
				code, coded = violated, true
			}
		}
		fields = append(fields, field)
	}
	problem := newProblem(http.StatusUnprocessableEntity, code)
	problem.Errors = &fields
	writeProblemBody(w, problem)
}

// StrictOptions maps the generated server's decode and handler errors to problem+json.
// Handler errors are logged but never echoed, so internal details don't leak to clients.
func StrictOptions() gen.StrictHTTPServerOptions {
	return gen.StrictHTTPServerOptions{
		RequestErrorHandlerFunc: func(w http.ResponseWriter, _ *http.Request, err error) {
			WriteProblem(w, http.StatusBadRequest, gen.ErrorCodeInvalidRequest, err.Error())
		},
		ResponseErrorHandlerFunc: writeErrorProblem,
	}
}

// writeErrorProblem is the single place where domain errors become HTTP statuses.
func writeErrorProblem(w http.ResponseWriter, r *http.Request, err error) {
	var (
		invalid  *core.ValidationError
		rejected *finance.PostingRejectedError
		pending  *finance.FiscalPeriodHasPendingDocumentsError
		missing  *finance.AccountMappingMissingError
	)
	switch {
	case errors.Is(err, core.ErrUnauthenticated):
		WriteProblem(w, http.StatusUnauthorized, gen.ErrorCodeUnauthenticated, "")
	case errors.Is(err, core.ErrInvalidCredentials):
		WriteProblem(w, http.StatusUnauthorized, gen.ErrorCodeInvalidCredentials, core.ErrInvalidCredentials.Error())
	case errors.Is(err, errMissingBody):
		WriteProblem(w, http.StatusBadRequest, gen.ErrorCodeInvalidRequest, errMissingBody.Error())
	case errors.Is(err, errPermissionDenied):
		WriteProblem(w, http.StatusForbidden, gen.ErrorCodePermissionDenied, "")
	case errors.Is(err, core.ErrCompanySettingsVersionConflict):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeCompanySettingsVersionConflict, core.ErrCompanySettingsVersionConflict.Error())
	case errors.Is(err, core.ErrVersionConflict):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeVersionConflict, core.ErrVersionConflict.Error())
	case errors.Is(err, core.ErrCostCenterNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, core.ErrCostCenterNotFound.Error())
	case errors.Is(err, finance.ErrManualJournalNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrManualJournalNotFound.Error())
	case errors.Is(err, finance.ErrTaxCodeNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrTaxCodeNotFound.Error())
	case errors.Is(err, sales.ErrCustomerNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, sales.ErrCustomerNotFound.Error())
	case errors.Is(err, sales.ErrSalesInvoiceNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, sales.ErrSalesInvoiceNotFound.Error())
	case errors.Is(err, core.ErrItemNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, core.ErrItemNotFound.Error())
	case errors.Is(err, finance.ErrAccountNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrAccountNotFound.Error())
	case errors.Is(err, finance.ErrAccountMappingNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrAccountMappingNotFound.Error())
	case errors.Is(err, finance.ErrAccountMappingLocked):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeAccountMappingLocked, finance.ErrAccountMappingLocked.Error())
	case errors.Is(err, finance.ErrAccountMapped):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeAccountMapped, finance.ErrAccountMapped.Error())
	case errors.Is(err, finance.ErrFiscalPeriodNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrFiscalPeriodNotFound.Error())
	case errors.Is(err, finance.ErrJournalEntryNotFound):
		WriteProblem(w, http.StatusNotFound, gen.ErrorCodeNotFound, finance.ErrJournalEntryNotFound.Error())
	case errors.Is(err, finance.ErrJournalEntryAlreadyReversed):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeJournalEntryNotReversible, finance.ErrJournalEntryAlreadyReversed.Error())
	case errors.Is(err, finance.ErrJournalEntryIsReversal):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeJournalEntryNotReversible, finance.ErrJournalEntryIsReversal.Error())
	case errors.Is(err, finance.ErrCloseOutOfOrder):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeFiscalPeriodOutOfOrder, finance.ErrCloseOutOfOrder.Error())
	case errors.Is(err, finance.ErrReopenOutOfOrder):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeFiscalPeriodOutOfOrder, finance.ErrReopenOutOfOrder.Error())
	case errors.As(err, &missing):
		WriteProblem(w, http.StatusConflict, gen.ErrorCodeAccountMappingMissing, missing.Error())
	case errors.As(err, &pending):
		writePendingDocumentsProblem(w, pending)
	case errors.As(err, &invalid):
		writeValidationProblem(w, invalid)
	case errors.As(err, &rejected):
		writePostingProblem(w, rejected)
	default:
		slog.ErrorContext(r.Context(), "api handler failed", "path", r.URL.Path, "error", err)
		WriteProblem(w, http.StatusInternalServerError, gen.ErrorCodeInternalError, "")
	}
}

func ParamErrorHandler(w http.ResponseWriter, _ *http.Request, err error) {
	WriteProblem(w, http.StatusBadRequest, gen.ErrorCodeInvalidRequest, err.Error())
}

// writePendingDocumentsProblem refuses a period close, counting the documents per kind that
// still await posting in it.
func writePendingDocumentsProblem(w http.ResponseWriter, pending *finance.FiscalPeriodHasPendingDocumentsError) {
	documents := make([]gen.PendingDocument, 0, len(pending.Documents))
	for _, d := range pending.Documents {
		documents = append(documents, gen.PendingDocument{DocumentType: gen.PendingDocumentDocumentType(d.DocumentType), Count: d.Count})
	}
	problem := newProblem(http.StatusConflict, gen.ErrorCodeFiscalPeriodHasPendingDocuments)
	detail := pending.Error()
	problem.Detail = &detail
	problem.PendingDocuments = &documents
	writeProblemBody(w, problem)
}
