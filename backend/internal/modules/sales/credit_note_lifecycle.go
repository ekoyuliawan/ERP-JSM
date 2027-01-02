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
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// JournalSourceCreditNote is the kind a Credit Note registers with the finance lifecycle, and the
// source of every Journal Entry it posts.
const JournalSourceCreditNote finance.JournalSourceType = "CREDIT_NOTE"

func creditNoteRef(id uuid.UUID, version int) finance.DocumentRef {
	return finance.DocumentRef{Type: JournalSourceCreditNote, ID: id, Version: version}
}

// Delete removes a DRAFT with its lines, provided version is still current.
func (s creditNotes) Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, creditNoteRef(id, version))
}

// CreditNoteDocument is the Credit Note as a Source Document of the finance lifecycle (ADR 0015). Like
// the Sales Invoice it posts to AR_TRADE, which no other source may (ADR 0013).
func CreditNoteDocument(pool *pgxpool.Pool) finance.DocumentAdapter {
	return func(fin finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := creditNoteChecker{q: q, finance: fin}
		return finance.SourceDocument{
			Type:            JournalSourceCreditNote,
			Label:           "Nota Kredit",
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingARTrade},
			Sequence:        core.DocumentTypeCreditNote,
			ErrNotFound:     ErrCreditNoteNotFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockCreditNote(ctx, id)
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID, Approved: row.ApprovedAt != nil}, err
			},
			Check:     checker.check,
			CheckVoid: checker.checkVoid,
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).SubmitCreditNote(ctx, store.SubmitCreditNoteParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnCreditNoteToDraft(ctx, store.ReturnCreditNoteToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Version: w.Version})
			},
			MarkApproved: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).ApproveCreditNote(ctx, store.ApproveCreditNoteParams{Now: w.At, By: w.By, ID: w.ID, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostCreditNote(ctx, store.PostCreditNoteParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidCreditNote(ctx, store.VoidCreditNoteParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteCreditNote(ctx, store.DeleteCreditNoteParams{ID: w.ID, Version: w.Version})
			},
			CountDated: func(ctx context.Context, tx pgx.Tx, status finance.DocumentStatus, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountCreditNotesDated(ctx, store.CountCreditNotesDatedParams{Status: string(status), FromDate: from, ToDate: to})
			},
		}
	}
}

// creditNoteChecker runs the Credit Note's own check for the lifecycle, with only what it needs.
type creditNoteChecker struct {
	q       *store.Queries
	finance finance.Service
}

// check builds the journal of the Credit Note id and names, inside tx, every violation the Posting Engine
// cannot see: an invoice no longer POSTED, a date before the invoice's or one that would leave it owing less than
// nothing before a later Void date (finance.BackdatedViolation), and a line cancelling more than POSTED
// Credit Notes left of its invoice line. The invoice and its lines stay locked until tx ends, so a payment or
// another Credit Note posting against them waits; submit and post check the same rules, since all of it may
// change while the document waits. Only post goes further: it needs the tax notes of an invoice with PPN
// (taxNoteGaps), since the buyer's note may come after submit, and it splits the Total into what reduces the
// invoice and what becomes Kredit Pelanggan, from what the invoice owes under the lock (AfterPost stores it). Both
// are of what reaches the receivable, the Total less the PPN the Customer collects (ADR 0025) and the PPh 23 the
// Credit Note corrects (pph23Correction), which AfterPost also takes off the invoice's Withholding Certificates.
func (c creditNoteChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetCreditNote(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read credit note: %w", err)
	}
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	lines, err := q.ListCreditNoteLines(ctx, id)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read credit note lines: %w", err)
	}
	// The invoice is locked as a payment settling it locks it, and before its lines, so the two never wait
	// on each other.
	invoices, err := q.LockSalesInvoicesToSettle(ctx, []uuid.UUID{header.SalesInvoiceID})
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock sales invoice: %w", err)
	}
	if err := q.LockSalesInvoiceLinesToCancel(ctx, header.SalesInvoiceID); err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock sales invoice lines: %w", err)
	}
	invoiceLines, err := q.ListInvoiceLinesToCancel(ctx, store.ListInvoiceLinesToCancelParams{SalesInvoiceID: header.SalesInvoiceID, ExcludedCreditNoteID: id})
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read sales invoice lines: %w", err)
	}
	reductions, err := invoiceReductions(ctx, q, uuid.Nil, header.SalesInvoiceID)
	if err != nil {
		return finance.DocumentCheck{}, err
	}

	correction, err := c.pph23Correction(ctx, tx, header, lines, invoiceLines)
	if err != nil {
		return finance.DocumentCheck{}, err
	}

	if err := c.retax(ctx, tx, &header, lines, invoiceLines); err != nil {
		return finance.DocumentCheck{}, err
	}

	var violations []finance.PostingViolation
	incomplete := false
	net := header.Total.Sub(creditNoteCollectedPPN(header)).Sub(correction.total)
	reduction := decimal.Zero
	switch {
	case len(invoices) == 0 || invoices[0].Status != string(finance.DocumentPosted):
		violations = append(violations, finance.PostingViolation{Field: "sales_invoice_id", Message: fmt.Sprintf("faktur %s belum diposting atau sudah dibatalkan", db.TextOf(header.InvoiceNumber))})
	default:
		if stage == finance.CheckPost {
			violations = append(violations, taxNoteGaps(CreditNoteInvoiceTax{TotalPPN: invoices[0].TotalPpn, TaxInvoiceNumber: invoices[0].TaxInvoiceNumber}, header.BuyerNoteNumber, header.BuyerNoteDate, header.DocumentDate)...)
		}
		taken := reductions[header.SalesInvoiceID]
		owed := decimal.Max(invoices[0].NetTotal.Sub(finance.PostedTotal(taken)), decimal.Zero)
		reduction = decimal.Min(net, owed)
		if net.IsNegative() && amountsFilled(lines) {
			violations = append(violations, correctionOverCreditNote(header.PpnCollectedByCustomer, correction.total, net.Add(correction.total), currency))
		}
		if header.DocumentDate.Before(invoices[0].InvoiceDate) {
			violations = append(violations, finance.PostingViolation{Field: "document_date", Message: "tanggal tidak boleh lebih awal dari tanggal faktur " + core.FormatDate(invoices[0].InvoiceDate)})
		} else if violation, found := finance.BackdatedViolation("tanggal Nota Kredit", header.DocumentDate, []finance.PendingReduction{{
			Owing: "faktur " + db.TextOf(header.InvoiceNumber), Owed: invoices[0].NetTotal, Amount: reduction, Reductions: taken,
		}}); found {
			violations = append(violations, violation)
		}
	}
	left := make(map[uuid.UUID]decimal.Decimal, len(invoiceLines))
	for _, r := range invoiceLines {
		left[r.ID] = r.Amount.Sub(r.Cancelled)
	}
	if header.Reason == "" {
		violations = append(violations, finance.PostingViolation{Field: "reason", Message: "Alasan pembatalan wajib diisi"})
		incomplete = true
	}
	for i, l := range lines {
		if !l.Amount.Valid {
			violations = append(violations, finance.PostingViolation{Field: finance.LineField(i, "amount"), Message: "Nilai dibatalkan wajib diisi"})
			incomplete = true
			continue
		}
		if l.Amount.Decimal.GreaterThan(left[l.SalesInvoiceLineID]) {
			violations = append(violations, finance.PostingViolation{
				Code: finance.PostingCreditNoteLineExceeded, Field: finance.LineField(i, "amount"),
				Message: fmt.Sprintf("Nilai dibatalkan %s melebihi sisa baris faktur %d yang dapat dibatalkan, yaitu %s", currency.Format(l.Amount.Decimal), l.InvoiceLineNo, currency.Format(left[l.SalesInvoiceLineID])),
			})
		}
	}
	if len(lines) == 0 {
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "Nota Kredit membutuhkan minimal satu baris"})
		incomplete = true
	}
	check := finance.DocumentCheck{
		Journal:           creditNoteJournal(header, lines, correction.total),
		Violations:        violations,
		JournalIncomplete: incomplete,
		Describe: func(number string) string {
			return fmt.Sprintf("Nota Kredit %s atas %s - %s", number, db.TextOf(header.InvoiceNumber), db.TextOf(header.BilledName))
		},
	}
	if stage == finance.CheckPost {
		credit := net.Sub(reduction)
		check.AfterPost = func(ctx context.Context, tx pgx.Tx, posted finance.PostedDocument) error {
			if err := c.storeTax(ctx, tx, header, lines); err != nil {
				return err
			}
			if err := c.q.WithTx(tx).AllocateCreditNote(ctx, store.AllocateCreditNoteParams{ID: id, InvoiceReduction: reduction, CreditAmount: credit, Pph23Correction: correction.total, Pph23DepositCorrection: correction.deposits.Amount}); err != nil {
				return fmt.Errorf("allocate credit note: %w", err)
			}
			if !correction.total.IsPositive() {
				return nil
			}
			return c.finance.ReduceWithholdingCertificates(ctx, tx, finance.WithholdingReduction{
				InvoiceID: header.SalesInvoiceID, CreditNoteID: id, CreditNoteNumber: posted.Number,
				Amount: correction.total.Sub(correction.deposits.Amount), Deposits: correction.deposits,
			})
		}
	}
	return check, nil
}

// amountsFilled says whether there are lines and each has its Nilai dibatalkan: without them the PPh 23 correction
// is worked from nothing, and the missing value is what the User is to be told.
func amountsFilled(lines []store.ListCreditNoteLinesRow) bool {
	return len(lines) > 0 && !slices.ContainsFunc(lines, func(l store.ListCreditNoteLinesRow) bool { return !l.Amount.Valid })
}

// correctionOverCreditNote refuses a Nota Kredit of which less reaches the receivable than the PPh 23 it corrects:
// the split of its value could not be stored. Only PPh 23 withheld above the estimate gets this far, so the User is
// sent to the receipt that recorded it.
func correctionOverCreditNote(collected bool, correction, reaching decimal.Decimal, currency finance.Currency) finance.PostingViolation {
	name := "Total"
	if collected {
		name = "nilai ke piutang"
	}
	return finance.PostingViolation{Field: "lines", Message: fmt.Sprintf(
		"Koreksi PPh 23 %s lebih besar dari %s %s. PPh 23 yang dicatat di penerimaan melebihi perkiraan; periksa penerimaan faktur ini dulu",
		currency.Format(correction), name, currency.Format(reaching))}
}

// retax works out again the DPP Nilai Lain and PPN of lines, and the totals in header, from what is left of the
// invoice lines now: a Credit Note posted or voided since the draft was saved changes what the last part takes.
func (c creditNoteChecker) retax(ctx context.Context, tx pgx.Tx, header *store.GetCreditNoteRow, lines []store.ListCreditNoteLinesRow, invoiceLines []store.ListInvoiceLinesToCancelRow) error {
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return err
	}
	var taxCodeIDs []uuid.UUID
	for _, l := range invoiceLines {
		if l.TaxCodeID != nil {
			taxCodeIDs = append(taxCodeIDs, *l.TaxCodeID)
		}
	}
	taxCodes, err := c.finance.LockTaxCodeRefs(ctx, tx, taxCodeIDs)
	if err != nil {
		return fmt.Errorf("resolve tax codes: %w", err)
	}
	invoiceLineByID := make(map[uuid.UUID]store.ListInvoiceLinesToCancelRow, len(invoiceLines))
	for _, l := range invoiceLines {
		invoiceLineByID[l.ID] = l
	}
	pricing := make([]finance.DraftPricingLine, len(lines))
	for i, l := range lines {
		pricing[i] = finance.DraftPricingLine{Quantity: decimal.NewNullDecimal(decimal.NewFromInt(1)), UnitPrice: l.Amount, Incomplete: !l.Amount.Valid}
		if l.TaxCodeID != nil {
			if taxCode, ok := taxCodes[*l.TaxCodeID]; ok {
				pricing[i].Tax = &taxCode.TaxRule
			}
		}
	}
	priced := finance.PriceDraftLines(pricing, currency).Lines
	for i, l := range lines {
		if !l.Amount.Valid {
			continue
		}
		priced[i] = creditedTax(priced[i], invoiceLineByID[l.SalesInvoiceLineID])
		lines[i].DppAmount, lines[i].PpnAmount = decimal.NewNullDecimal(priced[i].DPP), decimal.NewNullDecimal(priced[i].PPN)
	}
	totals := finance.TotalsOf(priced)
	header.TotalDpp, header.TotalPpn, header.Total = totals.TotalDPP, totals.TotalPPN, totals.Total
	return nil
}

// storeTax keeps the DPP Nilai Lain and PPN the Credit Note was posted with.
func (c creditNoteChecker) storeTax(ctx context.Context, tx pgx.Tx, header store.GetCreditNoteRow, lines []store.ListCreditNoteLinesRow) error {
	q := c.q.WithTx(tx)
	for _, l := range lines {
		if err := q.SetCreditNoteLineTax(ctx, store.SetCreditNoteLineTaxParams{CreditNoteID: header.ID, LineNo: l.LineNo, DppAmount: l.DppAmount.Decimal, PpnAmount: l.PpnAmount.Decimal}); err != nil {
			return fmt.Errorf("store the tax of credit note line %d: %w", l.LineNo, err)
		}
	}
	if err := q.SetCreditNoteTaxTotals(ctx, store.SetCreditNoteTaxTotalsParams{ID: header.ID, TotalDpp: header.TotalDpp, TotalPpn: header.TotalPpn, Total: header.Total}); err != nil {
		return fmt.Errorf("store the tax totals of the credit note: %w", err)
	}
	return nil
}

// correctedPPh23 is the Koreksi PPh 23 of a Credit Note: total, of which deposits.Amount comes off the Bukti Potong of
// the Uang Muka Pelanggan its invoice deducts.
type correctedPPh23 struct {
	total    decimal.Decimal
	deposits finance.DepositReduction
}

// pph23Correction is the PPh 23 the Credit Note corrects (Koreksi PPh 23): what the Customer withheld on the invoice
// and on the Uang Muka Pelanggan it deducts (depositPPh23Of) and no POSTED Credit Note corrected yet, less the Estimated
// PPh 23 of what stays of each invoice line once this Credit Note cancels its share, and never below nothing. The Bukti
// Potong need only cover the PPh 23 of the services still given, so only the excess is corrected: services the Customer
// never paid, and withheld nothing on, correct nothing. The invoice's own Bukti Potong lose it first. The estimate of
// what stays is the invoice's own (estimatedPPh23Of), so the two cannot differ. The invoice is locked by the caller, so
// no payment or other Credit Note of it moves what is left meanwhile, and the Bukti Potong are locked here.
func (c creditNoteChecker) pph23Correction(ctx context.Context, tx pgx.Tx, header store.GetCreditNoteRow, lines []store.ListCreditNoteLinesRow, invoiceLines []store.ListInvoiceLinesToCancelRow) (correctedPPh23, error) {
	var none correctedPPh23
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return none, err
	}
	cancelledNow := make(map[uuid.UUID]decimal.Decimal, len(lines))
	for _, l := range lines {
		cancelledNow[l.SalesInvoiceLineID] = cancelledNow[l.SalesInvoiceLineID].Add(l.Amount.Decimal)
	}
	estimate, err := estimatedPPh23Left(ctx, tx, c.finance, invoiceLines, currency, cancelledNow)
	if err != nil {
		return none, err
	}
	q := c.q.WithTx(tx)
	if err := lockWithholdingOfSale(ctx, tx, q, c.finance, header.SalesInvoiceID); err != nil {
		return none, err
	}
	figures, err := q.PPh23WithheldLeftOfSalesInvoice(ctx, store.PPh23WithheldLeftOfSalesInvoiceParams{SalesInvoiceID: header.SalesInvoiceID})
	if err != nil {
		return none, fmt.Errorf("read the PPh 23 withheld on the sales invoice: %w", err)
	}
	deposits, err := depositPPh23Of(ctx, tx, q, c.finance, []uuid.UUID{header.SalesInvoiceID}, uuid.Nil)
	if err != nil {
		return none, err
	}
	deposit := deposits[header.SalesInvoiceID]
	// Less than one rupiah over is only the cents withheld before the estimate was rounded (ADR 0022), not a service
	// cancelled. In another currency nothing above zero is that small.
	excess := figures.WithheldLeft.Add(deposit.left).Sub(estimate)
	if excess.LessThan(decimal.New(1, -currency.TaxDecimals())) {
		return none, nil
	}
	ofDeposits := decimal.Max(excess.Sub(decimal.Max(figures.WithheldLeft, decimal.Zero)), decimal.Zero)
	return correctedPPh23{total: excess, deposits: finance.DepositReduction{Amount: ofDeposits, Most: deposit.leftBy}}, nil
}

// checkVoid refuses the Void of a Credit Note whose Kredit Pelanggan a POSTED payment or refund drew, naming
// them: the credit would be taken back from a document that spent it. The credit sources the drawing
// documents lock include this Credit Note's row, which the lifecycle holds FOR UPDATE, so a draw and this
// Void never pass each other. It refuses too while another Credit Note's Koreksi PPh 23 would be too large without
// this one (creditNotesBlockingVoid), and when the Customer's credit would go below zero on a date without it
// (creditVoidViolations), which locks the Customer before the invoice, as posting a payment does. The invoice is
// locked as posting a Credit Note or payment over it and voiding its payments lock it, before the Bukti Potong:
// none of them moves what is read of it here until tx ends.
func (c creditNoteChecker) checkVoid(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetCreditNote(ctx, id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read credit note: %w", err)
	}
	users, err := q.ListCreditUserNumbersOfCreditNote(ctx, &id)
	if err != nil {
		return finance.VoidCheck{}, fmt.Errorf("read the documents that drew the credit of credit note %s: %w", id, err)
	}
	source := voidedSource{customerID: header.CustomerID, code: header.CustomerCode, date: header.DocumentDate, added: header.CreditAmount.Decimal}
	creditViolations, err := creditVoidViolations(ctx, q, "Kredit Pelanggan Nota Kredit ini", users, source, void.Date)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	if _, err := q.LockSalesInvoicesToSettle(ctx, []uuid.UUID{header.SalesInvoiceID}); err != nil {
		return finance.VoidCheck{}, fmt.Errorf("lock sales invoice: %w", err)
	}
	// Before correctedBuktiPotongViolations locks some of them, so that all are locked in one id order.
	if err := lockWithholdingOfSale(ctx, tx, q, c.finance, header.SalesInvoiceID); err != nil {
		return finance.VoidCheck{}, err
	}
	violations, err := c.correctedBuktiPotongViolations(ctx, tx, id)
	if err != nil {
		return finance.VoidCheck{}, err
	}
	numbers, err := creditNotesBlockingVoid(ctx, tx, q, c.finance, header.SalesInvoiceID, header.CurrencyCode, voidedDocument{creditNote: id})
	if err != nil {
		return finance.VoidCheck{}, err
	}
	if len(numbers) > 0 {
		violations = append(violations, blockingCorrectionViolation(numbers, "menjadi terlalu besar tanpa Nota Kredit ini"))
	}
	violations = append(violations, creditViolations...)
	return finance.VoidCheck{Violations: violations, AfterVoid: func(ctx context.Context, tx pgx.Tx, _ finance.VoidedDocument) error {
		return c.finance.RestoreWithholdingCertificates(ctx, tx, id)
	}}, nil
}

// correctedBuktiPotongViolations refuses a Void whose PPh 23 correction the Customer already answered with a corrected
// Bukti Potong: that Bukti Potong would no longer match what the invoice withheld.
func (c creditNoteChecker) correctedBuktiPotongViolations(ctx context.Context, tx pgx.Tx, id uuid.UUID) ([]finance.PostingViolation, error) {
	numbers, err := c.finance.CorrectedWithholdingNumbers(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	if len(numbers) == 0 {
		return nil, nil
	}
	return []finance.PostingViolation{{
		Code: finance.PostingWithholdingCorrectionReceived, Field: "withholding_certificates",
		Message: "Bukti Potong pembetulan " + strings.Join(numbers, ", ") + " atas koreksi PPh 23 Nota Kredit ini sudah dicatat",
	}}, nil
}

// creditNoteCollectedPPN is the PPN of a Credit Note that its invoice's Customer pays to the state: all of
// it when the invoice's PPN is collected. It is worked from the totals retax leaves, which net_total, a column
// of the stored ones, may not match yet.
func creditNoteCollectedPPN(header store.GetCreditNoteRow) decimal.Decimal {
	return collectedPPN(header.PpnCollectedByCustomer, header.TotalPpn, decimal.Zero)
}

// creditNoteJournal is the Journal Entry a Credit Note posts: Debit each line's Revenue Account by the
// value it cancels, Debit PPN Keluaran by the total PPN when above zero, and Kredit Piutang Usaha by the
// Total. It reverses the invoice for the part cancelled. PPN the Customer collects was never owed, so Piutang
// Usaha is credited the Total less it and PPN Keluaran is credited back by it, as the invoice debited it. When the Customer withheld PPh 23 on it, the correction
// is journalled gross as a payment's withholding is: Debit Piutang Usaha and Kredit PPh 23 Dibayar Dimuka, so the
// tax credit the Bukti Potong no longer supports does not stay.
func creditNoteJournal(header store.GetCreditNoteRow, lines []store.ListCreditNoteLinesRow, correction decimal.Decimal) finance.JournalRequest {
	j := finance.JournalRequest{Date: header.DocumentDate, DateField: "document_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate}
	for i, l := range lines {
		if !l.Amount.Valid {
			continue
		}
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			AccountID: valueOfID(l.RevenueAccountID), Side: finance.JournalSideDebit, AmountTx: l.Amount.Decimal, CostCenterID: l.CostCenterID, Memo: l.Description,
			Fields: finance.JournalLineFields{Account: finance.LineField(i, "revenue_account_id"), CostCenter: finance.LineField(i, "cost_center_id")},
		})
	}
	if header.TotalPpn.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideDebit, AmountTx: header.TotalPpn})
	}
	collected := creditNoteCollectedPPN(header)
	j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideCredit, AmountTx: header.Total.Sub(collected)})
	if collected.IsPositive() {
		j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: finance.AccountMappingPPNOut, Side: finance.JournalSideCredit, AmountTx: collected})
	}
	if correction.IsPositive() {
		j.Lines = append(j.Lines,
			finance.JournalRequestLine{Mapping: finance.AccountMappingARTrade, Side: finance.JournalSideDebit, AmountTx: correction},
			finance.JournalRequestLine{Mapping: finance.AccountMappingPPh23Prepaid, Side: finance.JournalSideCredit, AmountTx: correction},
		)
	}
	return j
}
