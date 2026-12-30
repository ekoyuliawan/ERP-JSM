package procurement

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/procurement/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// JournalSourceAPBill is the kind an AP Bill registers with the finance lifecycle, and the source
// of every Journal Entry it posts.
const JournalSourceAPBill finance.JournalSourceType = "AP_BILL"

const vendorBillNumberKey = "prc_ap_bills_vendor_bill_number_key"

// after is the document id read again once the action that answered err committed, or err.
func (s billDocuments) after(ctx context.Context, id uuid.UUID, err error) (APBill, error) {
	if err != nil {
		return APBill{}, err
	}
	return s.Get(ctx, id)
}

func (s billDocuments) Submit(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error) {
	return s.after(ctx, id, s.finance.SubmitDocument(ctx, by, s.doc.ref(id, version)))
}

func (s billDocuments) Post(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) (APBill, error) {
	return s.after(ctx, id, s.finance.PostDocument(ctx, by, s.doc.ref(id, version)))
}

func (s billDocuments) Void(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, void finance.DocumentVoid) (APBill, error) {
	return s.after(ctx, id, s.finance.VoidDocument(ctx, by, s.doc.ref(id, version), void))
}

func (s billDocuments) ReturnToDraft(ctx context.Context, by uuid.UUID, id uuid.UUID, version int, reason string) (APBill, error) {
	return s.after(ctx, id, s.finance.ReturnDocumentToDraft(ctx, by, s.doc.ref(id, version), reason))
}

func (s billDocuments) Delete(ctx context.Context, by uuid.UUID, id uuid.UUID, version int) error {
	return s.finance.DeleteDraft(ctx, by, s.doc.ref(id, version))
}

// APBillDocument is the AP Bill as a Source Document of the finance lifecycle (ADR 0015). It needs
// only the pool and core, so the composition root hands it to finance.New, which gives it finance
// to lock what a bill names.
func APBillDocument(pool *pgxpool.Pool, coreService core.Service) finance.DocumentAdapter {
	return billAdapter(pool, coreService, apBillDocument)
}

// VendorDepositDocument is the Vendor Deposit as a Source Document, run as the AP Bill is.
func VendorDepositDocument(pool *pgxpool.Pool, coreService core.Service) finance.DocumentAdapter {
	return billAdapter(pool, coreService, vendorDepositDocument)
}

func billAdapter(pool *pgxpool.Pool, coreService core.Service, doc apDocument) finance.DocumentAdapter {
	return func(ledger finance.Service) finance.SourceDocument {
		q := store.New(pool)
		checker := billChecker{q: q, core: coreService, finance: ledger, doc: doc}
		kind := string(doc.source)
		return finance.SourceDocument{
			Type:  doc.source,
			Label: doc.label,
			// Only the documents of payables post Utang Usaha, so it always equals what is owed to Vendors.
			ControlAccounts: []finance.AccountMappingCode{finance.AccountMappingAPTrade},
			Sequence:        doc.sequence,
			ErrNotFound:     doc.notFound,
			Lock: func(ctx context.Context, tx pgx.Tx, id uuid.UUID) (finance.LockedDocument, error) {
				row, err := q.WithTx(tx).LockAPBill(ctx, store.LockAPBillParams{ID: id, Kind: kind})
				return finance.LockedDocument{Status: finance.DocumentStatus(row.Status), Version: row.Version, JournalEntryID: row.JournalEntryID, SubmittedByUserID: row.SubmittedByUserID}, err
			},
			Check: checker.check,
			MarkSubmitted: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				rows, err := q.WithTx(tx).SubmitAPBill(ctx, store.SubmitAPBillParams{Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version})
				// Two bills with one number, submitted at once, both pass the check; the index lets one in.
				if db.IsUniqueViolation(err, vendorBillNumberKey) {
					return 0, &finance.PostingRejectedError{Violations: []finance.PostingViolation{{
						Field: "vendor_bill_number", Message: "sudah dipakai Tagihan Vendor atau Uang Muka Vendor lain dari Vendor ini yang diajukan atau diposting",
					}}}
				}
				return rows, err
			},
			MarkDraft: func(ctx context.Context, tx pgx.Tx, w finance.ReturnedWrite) (int64, error) {
				return q.WithTx(tx).ReturnAPBillToDraft(ctx, store.ReturnAPBillToDraftParams{Now: w.At, By: w.By, ReturnReason: w.Reason, ID: w.ID, Kind: kind, Version: w.Version})
			},
			MarkPosted: func(ctx context.Context, tx pgx.Tx, w finance.PostedWrite) (int64, error) {
				return q.WithTx(tx).PostAPBill(ctx, store.PostAPBillParams{
					Number: w.Number, JournalEntryID: w.JournalEntryID, Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version,
				})
			},
			MarkVoided: func(ctx context.Context, tx pgx.Tx, w finance.VoidedWrite) (int64, error) {
				return q.WithTx(tx).VoidAPBill(ctx, store.VoidAPBillParams{
					VoidDate: w.VoidDate, VoidReason: w.Reason, ReversalJournalEntryID: w.ReversalID,
					Now: w.At, By: w.By, ID: w.ID, Kind: kind, Version: w.Version,
				})
			},
			Delete: func(ctx context.Context, tx pgx.Tx, w finance.DocumentWrite) (int64, error) {
				return q.WithTx(tx).DeleteAPBill(ctx, store.DeleteAPBillParams{ID: w.ID, Kind: kind, Version: w.Version})
			},
			CheckVoid: func(ctx context.Context, tx pgx.Tx, id uuid.UUID, void finance.DocumentVoid) (finance.VoidCheck, error) {
				return checkAPBillVoid(ctx, tx, q, doc, id, void.Date)
			},
			CountSubmitted: func(ctx context.Context, tx pgx.Tx, from, to time.Time) (int64, error) {
				return q.WithTx(tx).CountSubmittedAPBills(ctx, store.CountSubmittedAPBillsParams{Kind: kind, FromDate: from, ToDate: to})
			},
		}
	}
}

// billChecker runs the AP Bill's own check for the lifecycle, with only what it needs.
type billChecker struct {
	q       *store.Queries
	core    core.Service
	finance finance.Service
	doc     apDocument
}

// check builds the journal of the bill id and names, inside tx, every violation the Posting Engine
// cannot see. Everything checked stays locked until tx ends. On submit it first works out the PPh 23
// from the Vendor as it is now and freezes that Vendor and its Payment Term on the bill; a rejected
// submit rolls all of it back with tx. Posting reads what was frozen.
func (c billChecker) check(ctx context.Context, tx pgx.Tx, id uuid.UUID, stage finance.CheckStage) (finance.DocumentCheck, error) {
	q := c.q.WithTx(tx)
	header, err := q.GetAPBill(ctx, store.GetAPBillParams{ID: id, Kind: string(c.doc.source)})
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("read %s: %w", c.doc.source, err)
	}
	vendor, err := q.LockVendorToBill(ctx, header.VendorID)
	if err != nil {
		return finance.DocumentCheck{}, fmt.Errorf("lock vendor: %w", err)
	}
	lines, err := billLines(ctx, q, id)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	deductions, err := billDeductions(ctx, q, id)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	currency, err := finance.CurrencyOf(header.CurrencyCode)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	// The deposits are locked right after the Vendor, the order every user of them shares.
	deposits, refusedDeposits, err := c.checkDeposits(ctx, q, header, currency)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	taxCodes, err := c.lockTaxCodes(ctx, tx, lines)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	isPKP, name, withheld := vendor.IsPkp, vendor.Name, header.TotalPph23
	if stage == finance.CheckSubmit {
		if withheld, err = c.freeze(ctx, tx, id, header, vendor, lines, taxCodes, currency); err != nil {
			return finance.DocumentCheck{}, err
		}
	} else if header.VendorIsPkp != nil {
		isPKP, name = *header.VendorIsPkp, db.TextOf(header.VendorName)
	}

	var violations []finance.PostingViolation
	if !vendor.IsActive {
		violations = append(violations, finance.PostingViolation{Field: "vendor_id", Message: "Vendor nonaktif"})
	}
	// What a Draf saved before it was complete still lacks (ADR 0019).
	missing := c.doc.incompleteViolations(header, lines, deductions)
	violations = append(violations, missing...)
	numbered, err := c.numberTaken(ctx, q, header)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	violations = append(violations, numbered...)
	refused, err := c.refusedLines(ctx, tx, lines, taxCodes, isPKP)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	refusedDeducted, err := c.refusedDeductions(ctx, tx, deductions)
	if err != nil {
		return finance.DocumentCheck{}, err
	}
	refused = append(append(refused, refusedDeducted...), refusedDeposits...)
	// What the deposits already booked comes off the bill's own taxes, never below zero.
	if deposits.ppn.GreaterThan(header.TotalPpn) {
		refused = append(refused, finance.PostingViolation{Field: "total_ppn", Message: "PPN tagihan sesudah dipotong uang muka tidak boleh negatif"})
	}
	// PPN added to a deposit's cost is already paid, so only an uncredited line may take it (#504).
	if paid, billed := uncreditedPPN(lines, deposits); paid.GreaterThan(billed) {
		refused = append(refused, finance.PostingViolation{Field: "total_ppn", Message: fmt.Sprintf(
			"PPN uang muka yang tidak dikreditkan (%s) melebihi PPN baris tagihan yang tidak dikreditkan (%s); "+
				"pisahkan baris senilai uang muka, lalu tandai PPN-nya tidak dapat dikreditkan "+
				"(bila masih selisih karena pembulatan, samakan PPN baris itu dengan PPN uang muka)", paid, billed)})
	}
	if deposits.pph23.GreaterThan(withheld) {
		refused = append(refused, finance.PostingViolation{Field: "total_pph23", Message: "PPh 23 tagihan sesudah dipotong uang muka tidak boleh negatif"})
	}
	owing := header
	owing.TotalDeposit, owing.TotalDepositPpn, owing.TotalDepositPph23 = deposits.total, deposits.ppn, deposits.pph23
	net := netPayable(owing, withheld)
	// A missing No. tagihan leaves the totals whole, so what is wrong with them is still said.
	incomplete := slices.ContainsFunc(missing, func(v finance.PostingViolation) bool { return v.Field != "vendor_bill_number" })
	switch {
	// Its totals leave out what is missing, so nothing is said of them.
	case incomplete:
	case c.doc.deposit && !header.Subtotal.IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "amount", Message: "harus lebih dari 0"})
		incomplete = true
	case len(lines) == 0:
		violations = append(violations, finance.PostingViolation{Field: "lines", Message: "tagihan membutuhkan minimal satu baris"})
		incomplete = true
	case !header.Total.IsPositive():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Total tagihan harus lebih dari 0"})
		incomplete = true
	case net.IsNegative():
		violations = append(violations, finance.PostingViolation{Field: "total", Message: "Utang ke Vendor tidak boleh kurang dari 0"})
		incomplete = true
	}
	// A submit keeps the shares as they are now; a post works them out again under the locks and keeps
	// them with the journal it writes. A rejected submit rolls them back with tx.
	var afterPost func(context.Context, pgx.Tx, finance.PostedDocument) error
	if stage == finance.CheckSubmit {
		if err := deposits.write(ctx, q, id); err != nil {
			return finance.DocumentCheck{}, err
		}
	} else {
		afterPost = func(ctx context.Context, tx pgx.Tx, _ finance.PostedDocument) error {
			if c.doc.deposit {
				return c.keepDepositAccount(ctx, tx, id)
			}
			return deposits.write(ctx, c.q.WithTx(tx), id)
		}
	}
	return finance.DocumentCheck{
		Journal:           billJournal(c.doc, header, lines, deductions, deposits, withheld, net),
		Violations:        append(violations, refused...),
		JournalIncomplete: incomplete,
		AfterPost:         afterPost,
		// Read on post only, where the submit froze the Vendor.
		Describe: func(number string) string {
			return fmt.Sprintf("%s %s - %s", c.doc.label, number, name)
		},
	}, nil
}

// keepDepositAccount records which Account the Uang Muka Vendor id debited, so a deduction of it
// credits the same one after PURCHASE_DEPOSIT is remapped. The posting holds the mapping still.
func (c billChecker) keepDepositAccount(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	account, found, err := c.finance.LockMappedAccount(ctx, tx, finance.AccountMappingPurchaseDeposit)
	if err != nil {
		return fmt.Errorf("read the account of the deposit: %w", err)
	}
	if !found {
		return fmt.Errorf("posted vendor deposit %s without a PURCHASE_DEPOSIT mapping", id)
	}
	if err := c.q.WithTx(tx).SetVendorDepositAccount(ctx, store.SetVendorDepositAccountParams{ID: id, DepositAccountID: &account}); err != nil {
		return fmt.Errorf("keep the account of the deposit: %w", err)
	}
	return nil
}

// freeze works out the PPh 23 of each line the User left to it from the Vendor as it is now and
// freezes that Vendor and its Payment Term on the DRAFT being submitted. It answers what the bill
// withholds.
func (c billChecker) freeze(
	ctx context.Context, tx pgx.Tx, id uuid.UUID, header store.GetAPBillRow, vendor store.LockVendorToBillRow,
	lines []store.ListAPBillLinesRow, taxCodes map[uuid.UUID]finance.TaxCodeRef, currency finance.Currency,
) (decimal.Decimal, error) {
	q := c.q.WithTx(tx)
	terms, err := c.finance.LockPaymentTermRefs(ctx, tx, []uuid.UUID{vendor.PaymentTermID})
	if err != nil {
		return decimal.Zero, fmt.Errorf("lock payment term: %w", err)
	}
	term, ok := terms[vendor.PaymentTermID]
	if !ok {
		return decimal.Zero, fmt.Errorf("payment term %s of the vendor is not one finance holds", vendor.PaymentTermID)
	}
	withheld := decimal.Zero
	for _, l := range lines {
		// An incomplete line withholds nothing: the submit is refused.
		if !l.Amount.Valid {
			continue
		}
		if l.Pph23Overridden {
			withheld = withheld.Add(l.Pph23Amount.Decimal)
			continue
		}
		amount := decimal.Zero
		if l.TaxCodeID != nil {
			amount = taxCodes[*l.TaxCodeID].ForPayee(vendor.Npwp != nil).EstimatePPh23(l.Amount.Decimal, currency)
		}
		withheld = withheld.Add(amount)
		if err := q.SetAPBillLinePPh23(ctx, store.SetAPBillLinePPh23Params{Pph23Amount: amount, ApBillID: id, LineNo: l.LineNo}); err != nil {
			return decimal.Zero, fmt.Errorf("set pph23 of line %d: %w", l.LineNo, err)
		}
	}
	params := store.FreezeBilledVendorParams{
		VendorName: vendor.Name, VendorType: vendor.VendorType, VendorNpwp: vendor.Npwp, VendorNitku: vendor.Nitku,
		VendorIsPkp: vendor.IsPkp, TermID: term.ID, TermNetDays: term.NetDays, TotalPph23: withheld, ID: header.ID, Kind: string(c.doc.source),
	}
	if term.Discount != nil {
		params.TermDiscountPercent = decimal.NullDecimal{Decimal: term.Discount.Percent, Valid: true}
		params.TermDiscountDays = pgtype.Int4{Int32: term.Discount.Days, Valid: true}
	}
	if err := q.FreezeBilledVendor(ctx, params); err != nil {
		return decimal.Zero, fmt.Errorf("freeze billed vendor: %w", err)
	}
	return withheld, nil
}

func numberTakenBy(header store.GetAPBillRow, holder string) []finance.PostingViolation {
	return []finance.PostingViolation{{
		Field: "vendor_bill_number", Message: "No. tagihan Vendor " + header.VendorBillNumber + " sudah dipakai " + holder,
	}}
}

// numberTaken refuses a number the Vendor already has on a bill submitted or posted, or on a row of a
// Saldo Awal Utang that is.
func (c billChecker) numberTaken(ctx context.Context, q *store.Queries, header store.GetAPBillRow) ([]finance.PostingViolation, error) {
	// A Draf without the number yet collides with nothing.
	if header.VendorBillNumber == "" {
		return nil, nil
	}
	others, err := q.ListAPBillsOfVendorNumber(ctx, store.ListAPBillsOfVendorNumberParams{
		VendorID: header.VendorID, VendorBillNumber: header.VendorBillNumber, ExcludedID: header.ID,
	})
	if err != nil {
		return nil, fmt.Errorf("read the bills with the same number: %w", err)
	}
	for _, o := range others {
		if o.Status == string(finance.DocumentSubmitted) || o.Status == string(finance.DocumentPosted) {
			label := o.DraftCode
			if o.Number != nil {
				label = *o.Number
			}
			return numberTakenBy(header, apDocumentOf(o.Kind).label+" "+label), nil
		}
	}
	opening, err := q.ListOpeningPayablesOfVendorNumber(ctx, store.ListOpeningPayablesOfVendorNumberParams{
		VendorID: header.VendorID, VendorBillNumber: header.VendorBillNumber,
	})
	if err != nil {
		return nil, fmt.Errorf("read the old bills with the same number: %w", err)
	}
	if len(opening) > 0 {
		label := opening[0].DraftCode
		if opening[0].Number != nil {
			label = *opening[0].Number
		}
		return numberTakenBy(header, "Saldo Awal Utang "+label), nil
	}
	return nil, nil
}

func (c billChecker) lockTaxCodes(ctx context.Context, tx pgx.Tx, lines []store.ListAPBillLinesRow) (map[uuid.UUID]finance.TaxCodeRef, error) {
	var ids []uuid.UUID
	for _, l := range lines {
		if l.TaxCodeID != nil {
			ids = append(ids, *l.TaxCodeID)
		}
	}
	taxCodes, err := c.finance.LockTaxCodeRefs(ctx, tx, ids)
	if err != nil {
		return nil, fmt.Errorf("lock tax codes: %w", err)
	}
	return taxCodes, nil
}

// lockNamedAccounts holds the Accounts a bill names, and what each is set aside for, until tx ends.
func (c billChecker) lockNamedAccounts(
	ctx context.Context, tx pgx.Tx, ids []uuid.UUID,
) (map[uuid.UUID]finance.PostingAccountRef, map[uuid.UUID]finance.AccountHolding, error) {
	accounts, err := c.finance.LockPostingAccountRefs(ctx, tx, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("lock accounts: %w", err)
	}
	holdings, err := c.finance.LockAccountHoldings(ctx, tx, ids)
	if err != nil {
		return nil, nil, fmt.Errorf("lock what the accounts are set aside for: %w", err)
	}
	return accounts, holdings, nil
}

// refusedAccount says why a row of a bill may not name the Account: it is of none of the types,
// which kinds names, or something else claims it.
func refusedAccount(
	account finance.PostingAccountRef, holding finance.AccountHolding, types []finance.AccountType, kinds string,
) []string {
	var reasons []string
	if !slices.Contains(types, account.Type) {
		reasons = append(reasons, "Akun "+account.Code+" harus Akun "+kinds)
	}
	if reason := refusedHolding(holding); reason != "" {
		reasons = append(reasons, "Akun "+account.Code+" "+reason)
	}
	return reasons
}

// refusedLines names what a line may no longer hold: an Account that is not an expense, asset or
// liability one or that something else claims, an inactive Tax Code, one with PPN for a Vendor not
// PKP, and what a line of no amount names, which no journal line carries to the Posting Engine
// (inactive Account or Cost Center). The Posting Engine checks the Account and Cost Center of the
// lines it posts.
func (c billChecker) refusedLines(
	ctx context.Context, tx pgx.Tx, lines []store.ListAPBillLinesRow, taxCodes map[uuid.UUID]finance.TaxCodeRef, isPKP bool,
) ([]finance.PostingViolation, error) {
	var accountIDs, costCenterIDs []uuid.UUID
	for _, l := range lines {
		if l.AccountID != nil {
			accountIDs = append(accountIDs, *l.AccountID)
		}
		if unposted := unpostedCostCenter(l); unposted != nil {
			costCenterIDs = append(costCenterIDs, *unposted)
		}
	}
	accounts, holdings, err := c.lockNamedAccounts(ctx, tx, accountIDs)
	if err != nil {
		return nil, err
	}
	costCenters, err := c.core.LockCostCenterRefs(ctx, tx, costCenterIDs)
	if err != nil {
		return nil, fmt.Errorf("lock cost centers: %w", err)
	}
	var violations []finance.PostingViolation
	refuse := func(i int, field, message string) {
		violations = append(violations, finance.PostingViolation{Field: c.doc.lineField(i, field), Message: message})
	}
	for i, l := range lines {
		if !l.Amount.Valid {
			continue
		}
		if l.AccountID != nil {
			account := accounts[*l.AccountID]
			for _, reason := range refusedAccount(account, holdings[*l.AccountID], billLineAccountTypes, "Beban, Aset, atau Liabilitas") {
				refuse(i, "account_id", reason)
			}
			if !postsAmount(l) && (!account.IsPostable || !account.IsActive) {
				refuse(i, "account_id", "Akun "+account.Code+" harus Akun Detail yang aktif")
			}
		}
		if l.TaxCodeID != nil {
			taxCode := taxCodes[*l.TaxCodeID]
			switch {
			case !taxCode.IsActive:
				refuse(i, "tax_code_id", "Kode Pajak "+taxCode.Code+" nonaktif")
			case !isPKP && taxCode.PPNRate.IsPositive():
				refuse(i, "tax_code_id", notPKPMessage)
			}
		}
		if unposted := unpostedCostCenter(l); unposted != nil {
			if costCenter := costCenters[*unposted]; !costCenter.IsActive {
				refuse(i, "cost_center_id", "Pusat Biaya "+costCenter.Code+" nonaktif")
			}
		}
	}
	return violations, nil
}

// refusedDeductions names what a deduction may no longer hold: an Account that is not an asset or
// liability one or that something else claims. Every deduction has an amount, so the Posting Engine
// checks the Account and Cost Center of each.
func (c billChecker) refusedDeductions(
	ctx context.Context, tx pgx.Tx, deductions []store.ListAPBillDeductionsRow,
) ([]finance.PostingViolation, error) {
	accountIDs := make([]uuid.UUID, 0, len(deductions))
	for _, d := range deductions {
		if d.AccountID != nil {
			accountIDs = append(accountIDs, *d.AccountID)
		}
	}
	accounts, holdings, err := c.lockNamedAccounts(ctx, tx, accountIDs)
	if err != nil {
		return nil, err
	}
	var violations []finance.PostingViolation
	for i, d := range deductions {
		if len(missingDeduction(db.TextOf(d.Description), d.AccountID, d.Amount)) > 0 {
			continue
		}
		for _, reason := range refusedAccount(accounts[*d.AccountID], holdings[*d.AccountID], deductionAccountTypes, "Aset atau Liabilitas") {
			violations = append(violations, finance.PostingViolation{Field: deductionField(i, "account_id"), Message: reason})
		}
	}
	return violations, nil
}

// lineDebit is what the line's Account is debited by: its amount, with the PPN that cannot be
// credited.
func lineDebit(l store.ListAPBillLinesRow) decimal.Decimal {
	if !l.Amount.Valid {
		return decimal.Zero
	}
	if l.PpnCreditable {
		return l.Amount.Decimal
	}
	return l.Amount.Decimal.Add(l.PpnAmount.Decimal)
}

// uncreditedPPN sums the PPN that cannot be credited: of the deposits deducted, and of the bill's
// lines.
func uncreditedPPN(lines []store.ListAPBillLinesRow, deposits deductedDeposits) (ofDeposits, ofLines decimal.Decimal) {
	for _, d := range deposits.lines {
		if !d.ppnCreditable {
			ofDeposits = ofDeposits.Add(d.PpnAmount)
		}
	}
	for _, l := range lines {
		if l.Amount.Valid && !l.PpnCreditable {
			ofLines = ofLines.Add(l.PpnAmount.Decimal)
		}
	}
	return ofDeposits, ofLines
}

// postsAmount says whether the line has a debit, and so a line in the bill's journal.
func postsAmount(l store.ListAPBillLinesRow) bool {
	return lineDebit(l).IsPositive()
}

// unpostedCostCenter is the Cost Center of a line of no amount; nil for any other line.
func unpostedCostCenter(l store.ListAPBillLinesRow) *uuid.UUID {
	if postsAmount(l) {
		return nil
	}
	return l.CostCenterID
}

// billJournal is the Journal Entry the bill posts on its posting date (spec #436): Debit each
// line's Account (Uang Muka Pembelian for a Uang Muka Vendor) by its amount and the PPN it cannot
// credit, Debit PPN Masukan by the PPN it can,
// Kredit Utang PPh 23 by what is withheld, Kredit the Account of each deduction, Kredit Uang Muka
// Pembelian by each deposit deducted (with its PPN when that was not credited), Kredit PPN Masukan and
// Debit Utang PPh 23 by what those deposits already booked, and Kredit Utang
// Usaha by what is owed to the Vendor. A line of nothing is left out, and an Account Mapping is
// asked for only where its line has an amount.
func billJournal(
	doc apDocument, header store.GetAPBillRow, lines []store.ListAPBillLinesRow, deductions []store.ListAPBillDeductionsRow,
	deposits deductedDeposits, withheld, net decimal.Decimal,
) finance.JournalRequest {
	j := finance.JournalRequest{
		Date: header.PostingDate, DateField: "posting_date", CurrencyCode: header.CurrencyCode, ExchangeRate: header.ExchangeRate,
	}
	credited := decimal.Zero
	for i, l := range lines {
		if l.Amount.Valid && l.PpnCreditable {
			credited = credited.Add(l.PpnAmount.Decimal)
		}
		if !postsAmount(l) {
			continue
		}
		debit := finance.JournalRequestLine{Side: finance.JournalSideDebit, AmountTx: lineDebit(l), CostCenterID: l.CostCenterID, Memo: db.TextOf(l.Description)}
		if l.AccountID == nil {
			debit.Mapping = finance.AccountMappingPurchaseDeposit
		} else {
			debit.AccountID = *l.AccountID
			debit.Fields = finance.JournalLineFields{Account: doc.lineField(i, "account_id"), CostCenter: doc.lineField(i, "cost_center_id")}
		}
		j.Lines = append(j.Lines, debit)
	}
	mapped := func(code finance.AccountMappingCode, side finance.JournalSide, amount decimal.Decimal, memo string) {
		if amount.IsPositive() {
			j.Lines = append(j.Lines, finance.JournalRequestLine{Mapping: code, Side: side, AmountTx: amount, Memo: memo})
		}
	}
	mapped(finance.AccountMappingPPNIn, finance.JournalSideDebit, credited, "")
	mapped(finance.AccountMappingPPh23Payable, finance.JournalSideCredit, withheld, "")
	for i, d := range deductions {
		if len(missingDeduction(db.TextOf(d.Description), d.AccountID, d.Amount)) > 0 {
			continue
		}
		j.Lines = append(j.Lines, finance.JournalRequestLine{
			AccountID: *d.AccountID, Side: finance.JournalSideCredit, AmountTx: d.Amount.Decimal, CostCenterID: d.CostCenterID, Memo: db.TextOf(d.Description),
			Fields: finance.JournalLineFields{Account: deductionField(i, "account_id"), CostCenter: deductionField(i, "cost_center_id")},
		})
	}
	depositPPN := decimal.Zero
	for i, d := range deposits.lines {
		credit := finance.JournalRequestLine{Side: finance.JournalSideCredit, AmountTx: d.credit(), Memo: d.Number}
		if d.account == nil {
			credit.Mapping = finance.AccountMappingPurchaseDeposit
		} else {
			credit.AccountID = *d.account
			credit.Fields = finance.JournalLineFields{Account: depositField(i, "vendor_deposit_id")}
		}
		j.Lines = append(j.Lines, credit)
		if d.ppnCreditable {
			depositPPN = depositPPN.Add(d.PpnAmount)
		}
	}
	mapped(finance.AccountMappingPPNIn, finance.JournalSideCredit, depositPPN, "")
	mapped(finance.AccountMappingPPh23Payable, finance.JournalSideDebit, deposits.pph23, "")
	mapped(finance.AccountMappingAPTrade, finance.JournalSideCredit, net, header.VendorBillNumber)
	return j
}
