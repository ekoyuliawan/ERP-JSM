package sales

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
)

// JournalSourceCustomerPayment is the kind a Customer Payment registers with the finance
// lifecycle, and the source of every Journal Entry it posts.
const JournalSourceCustomerPayment finance.JournalSourceType = "CUSTOMER_PAYMENT"

// customerPaymentNumbering counts a Cash Account's payments from 1 again every month: the
// voucher of a bank, as Kas Masuk is numbered.
var customerPaymentNumbering = core.SequenceTemplate{Format: "PP/{kode}/{YYYY}/{MM}/{SEQ:4}", ResetRule: core.ResetMonthly}

func paymentRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceCustomerPayment, ID: id, Version: version}
}

// paymentAfter is the document id read again once the action that answered err committed, or err.
func (s *service) paymentAfter(ctx context.Context, id uuid.UUID, err error) (CustomerPayment, error) {
	if err != nil {
		return CustomerPayment{}, err
	}
	return s.CustomerPayment(ctx, id)
}

func (s *service) SubmitCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerPayment, error) {
	return s.paymentAfter(ctx, id, s.finance.SubmitDocument(ctx, by, paymentRef(id, version)))
}

func (s *service) PostCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerPayment, error) {
	return s.paymentAfter(ctx, id, s.finance.PostDocument(ctx, by, paymentRef(id, version)))
}

func (s *service) VoidCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (CustomerPayment, error) {
	return s.paymentAfter(ctx, id, s.finance.VoidDocument(ctx, by, paymentRef(id, version), void))
}

func (s *service) ReturnCustomerPaymentToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (CustomerPayment, error) {
	return s.paymentAfter(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, paymentRef(id, version)))
}

func (s *service) DeleteCustomerPayment(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, paymentRef(id, version))
}

// CustomerPaymentDocument is the Customer Payment as a Source Document of the finance lifecycle
// (ADR 0015). Like the Sales Invoice it posts to AR_TRADE, which no other source may.
func CustomerPaymentDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := paymentChecker{q: q, finance: ledger}
		return finance.SourceDocument{
			Type:            JournalSourceCustomerPayment,
			Label:           "Penerimaan Pelanggan",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			Sequence:        core.DocumentTypeCustomerPayment,
			ScopedSequence:  &customerPaymentNumbering,
			ErrNotFound:     ErrCustomerPaymentNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockCustomerPayment(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID}, err
			},
			Check: checker.check,
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitCustomerPayment(ctx, store.SubmitCustomerPaymentParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).ReturnCustomerPaymentToDraft(ctx, store.ReturnCustomerPaymentToDraftParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostCustomerPayment(ctx, store.PostCustomerPaymentParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidCustomerPayment(ctx, store.VoidCustomerPaymentParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteCustomerPayment(ctx, store.DeleteCustomerPaymentParams{ID: w.ID, Version: w.Version})
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedCustomerPayments(ctx, store.CountSubmittedCustomerPaymentsParams{FromDate: from, ToDate: to})
			},
			CheckVoid: checker.checkVoid,
		}
	}
}

// paymentChecker runs the Customer Payment's own checks for the lifecycle, with only what they need.
type paymentChecker struct {
	q       *store.Queries
	finance finance.Service
}

// openInvoice is an invoice a payment names as the checks find it, locked until the transaction
// ends, with what is left of it once the other POSTED payments settled their parts.
type openInvoice struct {
	posted     bool
	customerID uuid.UUID
	// bookedOn is the date the invoice entered the ledger, the date of its Journal Entry: a Sales
	// Invoice's own date, but an old invoice's is the date of its Opening Receivable, not its old
	// invoice date. A payment dated before it would credit AR_TRADE before the debit it settles.
	bookedOn time.Time
	// openingNumber is the number of the Opening Receivable an old invoice belongs to, and empty for a Sales Invoice.
	openingNumber string
	// owed is what the invoice owed before anything took from it, and outstanding what is left of it.
	owed, outstanding decimal.Decimal
	// reductions are what the other payments and the Credit Notes, POSTED or VOIDED, take off it on their dates.
	reductions []finance.Reduction
}

// lockedInvoices are the invoices a payment's allocations name, as lockInvoices holds them.
type lockedInvoices struct {
	salesIDs, oldIDs []uuid.UUID
	sales            []store.LockSalesInvoicesToSettleRow
	old              []store.LockOldInvoicesToSettleRow
}

// lockInvoices locks the invoices of allocations in an order every payment shares: the Sales Invoices
// first, then the old invoices, each in id order. A Sales Invoice is held FOR NO KEY UPDATE and a POSTED
// Opening Receivable FOR SHARE with its row FOR NO KEY UPDATE, so until tx ends no void of either runs,
// and no other posting or Void of a payment, nor a Credit Note posting, moves what the invoice has left.
// Both posting and voiding a payment take these locks after the Cash Account, so neither waits on the
// other in a circle.
func lockInvoices(ctx context.Context, q *store.Queries, allocations []store.ListCustomerPaymentAllocationsRow) (lockedInvoices, error) {
	var locked lockedInvoices
	for _, a := range allocations {
		if a.SalesInvoiceID != nil {
			locked.salesIDs = append(locked.salesIDs, *a.SalesInvoiceID)
		} else if a.OpeningReceivableLineID != nil {
			locked.oldIDs = append(locked.oldIDs, *a.OpeningReceivableLineID)
		}
	}
	var err error
	if locked.sales, err = q.LockSalesInvoicesToSettle(ctx, locked.salesIDs); err != nil {
		return lockedInvoices{}, fmt.Errorf("lock sales invoices: %w", err)
	}
	if locked.old, err = q.LockOldInvoicesToSettle(ctx, locked.oldIDs); err != nil {
		return lockedInvoices{}, fmt.Errorf("lock old invoices: %w", err)
	}
	return locked, nil
}

// invoiceStates locks the invoices of allocations (lockInvoices) and says what each is. The second of two
// payments posting the same invoice reads what the first settled.
func invoiceStates(ctx context.Context, q *store.Queries, paymentID uuid.UUID, allocations []store.ListCustomerPaymentAllocationsRow) (map[uuid.UUID]openInvoice, error) {
	locked, err := lockInvoices(ctx, q, allocations)
	if err != nil {
		return nil, err
	}
	states := map[uuid.UUID]openInvoice{}
	reductions, err := salesInvoiceReductions(ctx, q, paymentID, locked.salesIDs)
	if err != nil {
		return nil, err
	}
	for _, r := range locked.sales {
		states[r.ID] = openInvoice{
			posted: r.Status == string(finance.DocumentPosted), customerID: r.CustomerID, bookedOn: r.InvoiceDate,
			owed: r.Total, outstanding: r.Total.Sub(finance.PostedTotal(reductions[r.ID])), reductions: reductions[r.ID],
		}
	}
	reductions, err = oldInvoiceReductions(ctx, q, paymentID, locked.oldIDs)
	if err != nil {
		return nil, err
	}
	for _, r := range locked.old {
		openingNumber := ""
		if r.DocumentNumber != nil {
			openingNumber = *r.DocumentNumber
		}
		states[r.ID] = openInvoice{
			posted: r.Status == string(finance.DocumentPosted), customerID: r.CustomerID, bookedOn: r.DocumentDate, openingNumber: openingNumber,
			owed: r.OutstandingAmount, outstanding: r.OutstandingAmount.Sub(finance.PostedTotal(reductions[r.ID])), reductions: reductions[r.ID],
		}
	}
	return states, nil
}

// salesInvoiceReductions is what the payments other than paymentID and the Credit Notes take off each of the
// Sales Invoices ids.
func salesInvoiceReductions(ctx context.Context, q *store.Queries, paymentID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID][]finance.Reduction, error) {
	rows, err := q.ReductionsOfSalesInvoices(ctx, store.ReductionsOfSalesInvoicesParams{Ids: ids, ExcludedPaymentID: paymentID})
	if err != nil {
		return nil, fmt.Errorf("read what sales invoices have settled: %w", err)
	}
	reductions := map[uuid.UUID][]finance.Reduction{}
	for _, r := range rows {
		reduction := paymentReduction(r.Number, r.DocumentDate, r.VoidDate, r.Amount)
		if r.CreditNote {
			reduction.Kind = "Nota Kredit"
		}
		reductions[r.InvoiceID] = append(reductions[r.InvoiceID], reduction)
	}
	return reductions, nil
}

// oldInvoiceReductions is what the payments other than paymentID take off each of the old invoices ids.
func oldInvoiceReductions(ctx context.Context, q *store.Queries, paymentID uuid.UUID, ids []uuid.UUID) (map[uuid.UUID][]finance.Reduction, error) {
	rows, err := q.ReductionsOfOldInvoices(ctx, store.ReductionsOfOldInvoicesParams{Ids: ids, ExcludedPaymentID: paymentID})
	if err != nil {
		return nil, fmt.Errorf("read what old invoices have settled: %w", err)
	}
	reductions := map[uuid.UUID][]finance.Reduction{}
	for _, r := range rows {
		reductions[r.InvoiceID] = append(reductions[r.InvoiceID], paymentReduction(r.Number, r.DocumentDate, r.VoidDate, r.Amount))
	}
	return reductions, nil
}

func paymentReduction(number string, date time.Time, voidDate *time.Time, amount decimal.Decimal) finance.Reduction {
	return finance.Reduction{Kind: "Penerimaan Pelanggan", Number: number, Date: date, VoidDate: voidDate, Amount: amount}
}

// check builds the journal of the payment id and names every violation the Posting Engine cannot
// see: a Cash Account or Customer no longer active, an invoice that is not an open one of the
// Customer's dated by the receipt, more settled than what is left now or on any date from the receipt date
// on (finance.BackdatedViolation), no invoice at all, cash
// received below the cash allocated, and more Kredit dipakai than the Customer has available. Submit
// and post check the same rules, since all of it may change while the document waits; the credit
// sources, the invoices and the Customer stay locked until tx ends.
func (c paymentChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetCustomerPayment(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read customer payment: %w", err)
	}
	allocations, err := q.ListCustomerPaymentAllocations(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read customer payment allocations: %w", err)
	}
	totalCredit := decimal.Zero
	for _, a := range allocations {
		totalCredit = totalCredit.Add(a.CreditUsed)
	}
	// The credit sources are locked before the Cash Account: a Void takes the source's row first and
	// the Cash Account after it, so waiting for the account first could wait on a Void that waits on it.
	sources, err := lockedCreditSources(ctx, q, header.CustomerID, header.DocumentDate, totalCredit)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	cash, err := c.cashAccountOf(ctx, tx, header)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	customerActive, err := lockCreditCustomer(ctx, q, header.CustomerID, stage == finance.CheckPost && totalCredit.IsPositive())
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	states, err := invoiceStates(ctx, q, id, allocations)
	if err != nil {
		return finance.DocumentCheck{}, err
	}

	var violations []finance.PostingViolation
	if !cash.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "cash_account_id", Message: fmt.Sprintf("Rekening Kas/Bank %s nonaktif", cash.Code)})
	}
	if !customerActive {
		violations = append(violations, finance.PostingViolation{Field: "customer_id", Message: fmt.Sprintf("Pelanggan %s nonaktif", header.CustomerCode)})
	}
	totalSettled, totalCash, totalPPh23, totalDiscount := decimal.Zero, decimal.Zero, decimal.Zero, decimal.Zero
	var takes []finance.PendingReduction
	for i, a := range allocations {
		totalSettled, totalCash, totalPPh23, totalDiscount = totalSettled.Add(a.Settled), totalCash.Add(a.Cash), totalPPh23.Add(a.Pph23Withheld), totalDiscount.Add(a.Discount)
		invoiceID := uuid.Nil
		if a.SalesInvoiceID != nil {
			invoiceID = *a.SalesInvoiceID
		} else if a.OpeningReceivableLineID != nil {
			invoiceID = *a.OpeningReceivableLineID
		}
		invoice := states[invoiceID]
		if violation, found := allocationViolation(i, a, invoice, header); found {
			violations = append(violations, violation)
		}
		// A line refused only for its date still counts towards the date named.
		if invoice.posted && invoice.customerID == header.CustomerID && a.Settled.LessThanOrEqual(invoice.outstanding) {
			takes = append(takes, finance.PendingReduction{Owing: "faktur " + a.InvoiceNumber, Owed: invoice.owed, Amount: a.Settled, Reductions: invoice.reductions})
		}
	}
	// The cash received beyond what the allocations took is the overpayment (Lebih bayar), the Customer Credit.
	overpayment := header.CashReceived.Sub(totalCash)
	incomplete := len(allocations) == 0 || overpayment.IsNegative()
	insufficient, short := insufficientCreditViolation(allocations, totalAvailable(sources), header.DocumentDate)
	// The date rule of the credit is only asked of credit that suffices, and of what the payment takes net of
	// what it overpays.
	if totalCredit.IsPositive() && !short {
		take, err := creditTake(ctx, q, header.CustomerID, header.CustomerCode, totalCredit.Sub(decimal.Max(overpayment, decimal.Zero)))
		if err != nil {
			return finance.DocumentCheck{}, err
		}
		takes = append(takes, take)
	}
	if violation, found := finance.BackdatedViolation("tanggal penerimaan", header.DocumentDate, takes); found {
		violations = append(violations, violation)
	}
	if short {
		violations = append(violations, insufficient)
	}
	if len(allocations) == 0 {
		violations = append(violations, finance.PostingViolation{
			Field:   "allocations",
			Message: "Penerimaan Pelanggan harus melunasi minimal satu faktur; uang yang diterima sebelum ada tagihan adalah Uang Muka Penjualan, yang belum didukung",
		})
	} else if incomplete {
		violations = append(violations, finance.PostingViolation{
			Field:   "cash_received",
			Message: fmt.Sprintf("Tunai diterima %s kurang dari jumlah Tunai alokasi %s", header.CashReceived, totalCash),
		})
	}

	request := finance.JournalRequest{
		Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
	}
	if !incomplete {
		if header.CashReceived.IsPositive() {
			request.Lines = append(request.Lines, finance.JournalRequestLine{
				AccountID: cash.Account.ID, Side: finance.JournalSideDebit, AmountTx: header.CashReceived,
				Fields: finance.JournalLineFields{Account: "cash_account_id"},
			})
		}
		if totalPPh23.IsPositive() {
			request.Lines = append(request.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPh23Prepaid, Side: finance.JournalSideDebit, AmountTx: totalPPh23})
		}
		// A cash discount after the invoice leaves its DPP as it was, so PPN Keluaran is not corrected.
		if totalDiscount.IsPositive() {
			request.Lines = append(request.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingSalesDiscount, Side: finance.JournalSideDebit, AmountTx: totalDiscount})
		}
		// Gross lines: the credit used is debited and what was settled and overpaid credited, both to AR_TRADE,
		// so the ledger shows each as it happened rather than their difference.
		if totalCredit.IsPositive() {
			request.Lines = append(request.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: totalCredit})
		}
		request.Lines = append(request.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideCredit, AmountTx: totalSettled.Add(overpayment)})
	}
	customerCode := header.CustomerCode
	check := finance.DocumentCheck{
		Journal: request, Violations: violations, JournalIncomplete: incomplete,
		Describe: func(number string) string { return "Penerimaan Pelanggan " + number + " dari " + customerCode },
	}
	if stage == finance.CheckPost {
		check.Scope = core.DocumentScope{ID: cash.ID, Code: cash.Code}
		draws := drawCredit(sources, totalCredit)
		check.AfterPost = func(ctx context.Context, tx pgx.Tx, posted finance.PostedDocument) error {
			if err := recordCreditUses(ctx, c.q.WithTx(tx), creditUser{payment: &id}, draws); err != nil {
				return err
			}
			return c.finance.CreateWithholdingCertificates(ctx, tx, withholdingCertificatesOf(header, allocations, posted.Number))
		}
	}
	return check, nil
}

// withholdingCertificatesOf is the PENDING Withholding Certificate (Bukti Potong) each allocation
// that has PPh 23 withheld makes once the payment numbered number is POSTED.
func withholdingCertificatesOf(header store.GetCustomerPaymentRow, allocations []store.ListCustomerPaymentAllocationsRow, number string) []finance.NewWithholdingCertificate {
	var certificates []finance.NewWithholdingCertificate
	for _, a := range allocations {
		if !a.Pph23Withheld.IsPositive() {
			continue
		}
		certificate := finance.NewWithholdingCertificate{
			CustomerID: header.CustomerID, CustomerPaymentID: header.ID, CustomerPaymentNumber: number, LineNo: int(a.LineNo),
			InvoiceNumber: a.InvoiceNumber, Amount: a.Pph23Withheld, WithheldDate: header.DocumentDate,
		}
		if a.SalesInvoiceID != nil {
			certificate.InvoiceKind, certificate.InvoiceID = string(InvoiceKindSales), *a.SalesInvoiceID
		} else if a.OpeningReceivableLineID != nil {
			certificate.InvoiceKind, certificate.InvoiceID = string(InvoiceKindOld), *a.OpeningReceivableLineID
		}
		certificates = append(certificates, certificate)
	}
	return certificates
}

// allocationViolation is why allocation i, number i of the payment header, may not settle its
// invoice as it is now, or false when it may.
func allocationViolation(i int, a store.ListCustomerPaymentAllocationsRow, invoice openInvoice, header store.GetCustomerPaymentRow) (finance.PostingViolation, bool) {
	at := func(field string) string { return fmt.Sprintf("allocations.%d.%s", i, field) }
	switch {
	case !invoice.posted:
		return finance.PostingViolation{Field: at("invoice_id"), Message: fmt.Sprintf("faktur %s belum diposting atau sudah dibatalkan", a.InvoiceNumber)}, true
	case invoice.customerID != header.CustomerID:
		return finance.PostingViolation{Field: at("invoice_id"), Message: fmt.Sprintf("faktur %s milik Pelanggan lain", a.InvoiceNumber)}, true
	case invoice.bookedOn.After(header.DocumentDate):
		received := header.DocumentDate.Format(time.DateOnly)
		message := fmt.Sprintf("faktur %s bertanggal %s, sesudah tanggal penerimaan %s", a.InvoiceNumber, invoice.bookedOn.Format(time.DateOnly), received)
		if invoice.openingNumber != "" {
			message = fmt.Sprintf("faktur lama %s tercatat di Saldo Awal Piutang %s bertanggal %s, sesudah tanggal penerimaan %s", a.InvoiceNumber, invoice.openingNumber, invoice.bookedOn.Format(time.DateOnly), received)
		}
		return finance.PostingViolation{Field: at("invoice_id"), Message: message}, true
	case a.Settled.GreaterThan(invoice.outstanding):
		return finance.PostingViolation{
			Field:   at("cash"),
			Message: fmt.Sprintf("Dilunasi %s melebihi sisa faktur %s, yaitu %s", a.Settled, a.InvoiceNumber, invoice.outstanding),
		}, true
	}
	return finance.PostingViolation{}, false
}

// cashAccountOf is the Cash Account of the payment, kept as it is (FOR SHARE) until tx ends.
func (c paymentChecker) cashAccountOf(ctx context.Context, tx pgx.Tx, header store.GetCustomerPaymentRow) (finance.CashAccountRef, error) {
	cashAccounts, err := c.finance.LockCashAccountRefs(ctx, tx, []uuid.UUID{header.CashAccountID})
	if err != nil {
		return finance.CashAccountRef{}, err
	}
	cash, ok := cashAccounts[header.CashAccountID]
	if !ok {
		return finance.CashAccountRef{}, fmt.Errorf("customer payment %s: %w", header.ID, finance.ErrCashAccountNotFound)
	}
	return cash, nil
}

// checkVoid is what voiding a Customer Payment needs besides its reversal: the cash it took in
// is taken out again on the void date, which may not leave the Cash Account below zero, no
// Withholding Certificate of it may have its Bukti Potong received, and no other POSTED payment may have
// drawn its overpayment, and no Credit Note's Koreksi PPh 23 may be left too large without it, save where it goes
// first as the consumer of that Credit Note's credit (creditNotesBlockingVoid). The void already holds the Cash Account FOR UPDATE (it locks those of the entry
// it reverses) and the payment itself, which a payment drawing its credit waits for. The invoices it
// settled are locked here, as posting locks them, so a Credit Note posting on one of them runs before
// this void or after it, never between reading the PPh 23 withheld and reducing its Bukti Potong. The
// certificates are locked here too, after the invoices, so none is received while the void runs. A
// payment that added to the Customer's credit is checked against it first (creditVoidViolations), which
// locks the Customer before the invoices. Its Void effect deletes the PENDING certificates and gives back the credit it drew.
func (c paymentChecker) checkVoid(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetCustomerPayment(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read customer payment: %w", err)
	}
	cash, err := c.cashAccountOf(ctx, tx, header)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	allocations, err := q.ListCustomerPaymentAllocations(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read customer payment allocations: %w", err)
	}
	// The credit rule is read before the invoices are locked: the Customer is locked before them, as
	// posting does. A payment another one drew from is refused for that instead.
	users, err := q.ListCreditUserNumbersOfPayment(ctx, &id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the payments that drew the credit of %s: %w", id, err)
	}
	creditViolations := creditUsedByOthersViolation("Lebih bayar penerimaan ini", users)
	if len(users) == 0 {
		added := header.CashReceived
		for _, a := range allocations {
			added = added.Sub(a.Cash).Sub(a.CreditUsed)
		}
		source := voidedSource{customerID: header.CustomerID, code: header.CustomerCode, date: header.DocumentDate, added: added}
		if creditViolations, err = creditVoidViolations(ctx, q, source, void.Date); err != nil {
			return finance.VoidCheck{}, err
		}
	}
	locked, err := lockInvoices(ctx, q, allocations)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	violations, err := c.finance.CashBalanceViolations(ctx, tx, cash, void.Date, header.CashReceived.Neg())
	if err != nil {
		return finance.VoidCheck{}, err
	}
	received, err := c.finance.ReceivedWithholdingCertificateNumbers(ctx, tx, id)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	if len(received) > 0 {
		violations = append(violations, finance.PostingViolation{
			Code: finance.PostingWithholdingCertificateReceived, Field: "withholding_certificates",
			Message: "Bukti Potong " + strings.Join(received, ", ") + " atas penerimaan ini sudah diterima; batalkan penerimaannya lebih dulu",
		})
	}
	corrected, err := c.finance.ReducedWithholdingCreditNoteNumbers(ctx, tx, id)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	// A Credit Note that took PPh 23 off this payment's Bukti Potong, and one whose Koreksi PPh 23 only counted on what
	// this payment withheld, are refused as one.
	for _, invoiceID := range locked.salesIDs {
		numbers, err := creditNotesBlockingVoid(ctx, tx, q, c.finance, invoiceID, header.CurrencyCode, voidedDocument{payment: id})
		if err != nil {
			return finance.VoidCheck{}, err
		}
		corrected = append(corrected, numbers...)
	}
	slices.Sort(corrected)
	if corrected = slices.Compact(corrected); len(corrected) > 0 {
		violations = append(violations, blockingCorrectionViolation(corrected, "memperhitungkan PPh 23 penerimaan ini"))
	}
	violations = append(violations, creditViolations...)
	return finance.VoidCheck{Violations: violations, AfterVoid: func(ctx context.Context, tx pgx.Tx, _ finance.VoidedDocument) error {
		if err := q.DeleteCreditUsesOfPayment(ctx, &id); err != nil {
			return fmt.Errorf("give back the credit drawn by %s: %w", id, err)
		}
		return c.finance.DeletePendingWithholdingCertificates(ctx, tx, id)
	}}, nil
}
