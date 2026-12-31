package finance_test

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
)

// recordedLifecycle notes each action it is asked for and answers err to all of them.
type recordedLifecycle struct {
	finance.SourceDocumentLifecycle
	err   error
	calls []string
	refs  []finance.DocumentRef
}

func (l *recordedLifecycle) record(call string, ref finance.DocumentRef) error {
	l.calls = append(l.calls, call)
	l.refs = append(l.refs, ref)
	return l.err
}

func (l *recordedLifecycle) SubmitDocument(_ context.Context, _ uuid.UUID, ref finance.DocumentRef) error {
	return l.record("submit", ref)
}

func (l *recordedLifecycle) ReturnDocumentToDraft(_ context.Context, _ uuid.UUID, ref finance.DocumentRef, reason string) error {
	return l.record("return "+reason, ref)
}

func (l *recordedLifecycle) PostDocument(_ context.Context, _ uuid.UUID, ref finance.DocumentRef) error {
	return l.record("post", ref)
}

func (l *recordedLifecycle) VoidDocument(_ context.Context, _ uuid.UUID, ref finance.DocumentRef, void finance.DocumentVoid) error {
	return l.record("void "+void.Reason, ref)
}

func TestEveryStepAnswersTheDocumentReadAgainAndAFailedStepReadsNothing(t *testing.T) {
	ctx := context.Background()
	by, id := uuid.New(), uuid.New()
	steps := map[string]func(finance.DocumentSteps[string]) (string, error){
		"submit": func(d finance.DocumentSteps[string]) (string, error) { return d.Submit(ctx, by, id, 3) },
		"return salah": func(d finance.DocumentSteps[string]) (string, error) {
			return d.ReturnToDraft(ctx, by, id, 3, "salah")
		},
		"post": func(d finance.DocumentSteps[string]) (string, error) { return d.Post(ctx, by, id, 3) },
		"void batal": func(d finance.DocumentSteps[string]) (string, error) {
			return d.Void(ctx, by, id, 3, finance.DocumentVoid{Reason: "batal"})
		},
	}
	for call, step := range steps {
		for _, refusal := range []error{nil, finance.ErrVersionConflict} {
			ledger := &recordedLifecycle{err: refusal}
			read := 0
			documents := finance.StepsOf(ledger, testDocument, func(_ context.Context, got uuid.UUID) (string, error) {
				read++
				return "read " + got.String(), nil
			})

			document, err := step(documents)

			if !slices.Equal(ledger.calls, []string{call}) || !slices.Equal(ledger.refs, []finance.DocumentRef{{Type: testDocument, ID: id, Version: 3}}) {
				t.Errorf("%s: ledger got %q %v", call, ledger.calls, ledger.refs)
			}
			if !errors.Is(err, refusal) {
				t.Errorf("%s: err = %v, want %v", call, err, refusal)
			}
			want, reads := "read "+id.String(), 1
			if refusal != nil {
				want, reads = "", 0
			}
			if document != want || read != reads {
				t.Errorf("%s refused with %v: answered %q after %d reads, want %q after %d", call, refusal, document, read, want, reads)
			}
		}
	}
}
