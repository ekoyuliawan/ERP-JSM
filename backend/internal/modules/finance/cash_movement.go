package finance

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance/store"
)

// CashMovementLine is a Cash Disbursement or Cash Receipt line once read: Kas Keluar and Kas
// Masuk hold the same shape, so CashDisbursementLine and CashReceiptLine are this line itself.
type CashMovementLine struct {
	Account     AccountRef
	Side        JournalSide
	Amount      decimal.Decimal
	Description string
	CostCenter  *core.CostCenterRef
}

// cashMovementDoc is what a Cash Disbursement and Cash Receipt share once read: everything but
// who the money moved with, which keeps its own name (Payee or Payer) on the document that
// embeds this.
type cashMovementDoc struct {
	ID           uuid.UUID
	DraftCode    string
	Number       *string
	Status       DocumentStatus
	CashAccount  CashAccountRef
	DocumentDate time.Time
	Reference    string
	Notes        string
	Currency     Currency
	ExchangeRate decimal.Decimal
	Lines        []CashMovementLine
	NetTotal     decimal.Decimal
	Version      int32
	Trail        DocumentTrail
}

// cashMovementRow is a Cash Disbursement or Cash Receipt header's shared fields, read by the
// caller from its own sqlc row type.
type cashMovementRow struct {
	id, cashAccountID      uuid.UUID
	draftCode              string
	number                 *string
	status                 string
	documentDate           time.Time
	reference, notes       *string
	currencyCode           string
	exchangeRate, netTotal decimal.Decimal
	version                int32
	trail                  DocumentTrailRecord
}

type cashMovementLineRow struct {
	accountID                uuid.UUID
	accountCode, accountName string
	side                     string
	amount                   decimal.Decimal
	description              *string
	costCenterID             *uuid.UUID
}

// toCashMovement is what reading a Cash Disbursement or Cash Receipt shares once its caller has
// turned its own sqlc rows into row and lines: the Currency, the Document Trail, the Cash
// Account snapshot and every line's Cost Center.
func (s *service) toCashMovement(ctx context.Context, tx pgx.Tx, kind string, row cashMovementRow, lines []cashMovementLineRow) (cashMovementDoc, error) {
	currency, err := CurrencyOf(row.currencyCode)
	if err != nil {
		return cashMovementDoc{}, fmt.Errorf("%s %s: %w", kind, row.id, err)
	}
	trail, err := s.DocumentTrail(ctx, tx, row.trail)
	if err != nil {
		return cashMovementDoc{}, fmt.Errorf("%s %s: %w", kind, row.id, err)
	}
	cashAccount, err := s.cashAccountIn(ctx, tx, row.cashAccountID)
	if err != nil {
		return cashMovementDoc{}, fmt.Errorf("%s %s: %w", kind, row.id, err)
	}
	var costCenterIDs []uuid.UUID
	for _, l := range lines {
		if l.costCenterID != nil {
			costCenterIDs = append(costCenterIDs, *l.costCenterID)
		}
	}
	costCenters, err := s.core.CostCenterRefsIn(ctx, tx, costCenterIDs)
	if err != nil {
		return cashMovementDoc{}, fmt.Errorf("look up cost centers of %s %s: %w", kind, row.id, err)
	}
	document := cashMovementDoc{
		ID: row.id, DraftCode: row.draftCode, Number: row.number, Status: DocumentStatus(row.status),
		CashAccount: cashAccount, DocumentDate: row.documentDate, Reference: textOf(row.reference), Notes: textOf(row.notes),
		Currency: currency, ExchangeRate: row.exchangeRate, Lines: make([]CashMovementLine, 0, len(lines)),
		NetTotal: row.netTotal, Version: row.version, Trail: trail,
	}
	for _, l := range lines {
		line := CashMovementLine{
			Account: AccountRef{ID: l.accountID, Code: l.accountCode, Name: l.accountName},
			Side:    JournalSide(l.side), Amount: l.amount, Description: textOf(l.description),
		}
		if l.costCenterID != nil {
			ref := costCenters[*l.costCenterID]
			line.CostCenter = &ref
		}
		document.Lines = append(document.Lines, line)
	}
	return document, nil
}

// cashAccountIn reads the Cash Account through the caller's transaction, so a document is shown
// with the Cash Account as of the same snapshot as its own rows.
func (s *service) cashAccountIn(ctx context.Context, tx pgx.Tx, id uuid.UUID) (CashAccountRef, error) {
	rows, err := s.q.WithTx(tx).ListCashAccountRefs(ctx, []uuid.UUID{id})
	if err != nil {
		return CashAccountRef{}, fmt.Errorf("read cash account: %w", err)
	}
	if len(rows) != 1 {
		return CashAccountRef{}, fmt.Errorf("cash account %s: %w", id, ErrCashAccountNotFound)
	}
	return toCashAccountRef(rows[0]), nil
}

// cashMovementSummary is what a Cash Disbursement and Cash Receipt list row shares, without
// lines; the document embedding it adds Payee or Payer.
type cashMovementSummary struct {
	ID           uuid.UUID
	DraftCode    string
	Number       *string
	Status       DocumentStatus
	CashAccount  CashAccountRef
	DocumentDate time.Time
	Reference    string
	Currency     Currency
	NetTotal     decimal.Decimal
}

type cashMovementSummaryRow struct {
	id             uuid.UUID
	draftCode      string
	number         *string
	status         string
	cashAccountRow store.ListCashAccountRefsRow
	documentDate   time.Time
	reference      *string
	currencyCode   string
	netTotal       decimal.Decimal
}

func toCashMovementSummary(kind string, row cashMovementSummaryRow) (cashMovementSummary, error) {
	currency, err := CurrencyOf(row.currencyCode)
	if err != nil {
		return cashMovementSummary{}, fmt.Errorf("%s %s: %w", kind, row.id, err)
	}
	return cashMovementSummary{
		ID: row.id, DraftCode: row.draftCode, Number: row.number, Status: DocumentStatus(row.status),
		CashAccount: toCashAccountRef(row.cashAccountRow), DocumentDate: row.documentDate, Reference: textOf(row.reference),
		Currency: currency, NetTotal: row.netTotal,
	}, nil
}

// statusFilterOf is a document status filter as the store layer expects it: nil unless set.
func statusFilterOf(status *DocumentStatus) *string {
	if status == nil {
		return nil
	}
	st := string(*status)
	return &st
}

// sideAmount is a line's side and amount, independent of which document's own line type it
// came from, so netCashTotal is shared by every cash document.
type sideAmount struct {
	Side   JournalSide
	Amount decimal.Decimal
}

// netCashTotal is what a cash document moves through its Cash Account: the lines on defaultSide
// less those on the other.
func netCashTotal(defaultSide JournalSide, lines []sideAmount) decimal.Decimal {
	total := decimal.Zero
	for _, l := range lines {
		if l.Side == defaultSide {
			total = total.Add(l.Amount)
		} else {
			total = total.Sub(l.Amount)
		}
	}
	return total
}

// cashMovementCheckLine is a line's shared fields for checkCashMovement, read by the caller from
// its own sqlc row type.
type cashMovementCheckLine struct {
	accountID    uuid.UUID
	accountCode  string
	side         JournalSide
	amount       decimal.Decimal
	costCenterID *uuid.UUID
	description  *string
}

// cashMovementCheck is what checkCashMovement needs of a Cash Disbursement or Cash Receipt to
// build its check, read by the caller from its own sqlc row types.
type cashMovementCheck struct {
	id            uuid.UUID
	cashAccountID uuid.UUID
	documentDate  time.Time
	currencyCode  string
	exchangeRate  decimal.Decimal
	netTotal      decimal.Decimal
	lines         []cashMovementCheckLine
	describe      func(number string) string
}

// checkCashMovement is the check shared by every cash document with a single Cash Account and a
// net total posted to its Account: defaultSide is the line side the net total is computed from,
// and cashAccountSide (always the opposite) is what posts to the Cash Account's own Account.
// Submit and post check the same rules, since the Cash Account and the Accounts may change while
// the document waits.
func (s *service) checkCashMovement(
	ctx context.Context, tx pgx.Tx, stage CheckStage, kind string, defaultSide, cashAccountSide JournalSide, m cashMovementCheck,
) (DocumentCheck, error) {
	cashAccounts, err := s.LockCashAccountRefs(ctx, tx, []uuid.UUID{m.cashAccountID})
	if err != nil {
		return DocumentCheck{}, err
	}
	cashAccount, ok := cashAccounts[m.cashAccountID]
	if !ok {
		return DocumentCheck{}, fmt.Errorf("%s %s: %w", kind, m.id, ErrCashAccountNotFound)
	}

	var violations []PostingViolation
	if !cashAccount.IsActive {
		violations = append(violations, PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cashAccount.Code)})
	}
	ids := make([]uuid.UUID, len(m.lines))
	for i, l := range m.lines {
		ids[i] = l.accountID
	}
	owners, err := s.cashAccountOwners(ctx, tx, ids)
	if err != nil {
		return DocumentCheck{}, err
	}
	sides := make([]sideAmount, len(m.lines))
	request := JournalRequest{
		Date: m.documentDate, DateField: "document_date", CurrencyCode: m.currencyCode, ExchangeRate: m.exchangeRate,
		Lines: make([]JournalRequestLine, 0, len(m.lines)+1),
	}
	for i, l := range m.lines {
		sides[i] = sideAmount{Side: l.side, Amount: l.amount}
		if owner, owned := owners[l.accountID]; owned {
			violations = append(violations, PostingViolation{
				Field:   lineField(i, "account_id"),
				Message: fmt.Sprintf("Akun %s milik Rekening Kas/Bank %s; pindahkan dana antarrekening lewat Transfer Kas/Bank", l.accountCode, owner),
			})
		}
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: l.accountID, Side: l.side, AmountTx: l.amount, CostCenterID: l.costCenterID, Memo: textOf(l.description),
		})
	}
	net := netCashTotal(defaultSide, sides)
	if !net.Equal(m.netTotal) {
		return DocumentCheck{}, fmt.Errorf("%s %s: its lines sum to %s, but it holds a net total of %s", kind, m.id, net, m.netTotal)
	}
	incomplete := !net.IsPositive()
	if incomplete {
		violations = append(violations, PostingViolation{Field: "net_total", Message: "Total bersih harus lebih dari 0"})
	} else {
		request.Lines = append(request.Lines, JournalRequestLine{
			AccountID: cashAccount.Account.ID, Side: cashAccountSide, AmountTx: net,
			Fields: JournalLineFields{Account: "cash_account_id"},
		})
	}

	check := DocumentCheck{Journal: request, Violations: violations, JournalIncomplete: incomplete, Describe: m.describe}
	if stage == CheckPost {
		check.Scope = core.DocumentScope{ID: cashAccount.ID, Code: cashAccount.Code}
	}
	return check, nil
}

// cashAccountOwners is the code of the Cash Account that owns each of ids, for the Accounts
// that have one; shared by every cash document that may not name another Cash Account's Account.
func (s *service) cashAccountOwners(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	owned, err := s.q.WithTx(tx).CashAccountsOfAccounts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("find the cash accounts of the lines' accounts: %w", err)
	}
	owners := make(map[uuid.UUID]string, len(owned))
	for _, o := range owned {
		owners[o.AccountID] = o.Code
	}
	return owners, nil
}

func lineField(i int, field string) string {
	return fmt.Sprintf("lines.%d.%s", i, field)
}
