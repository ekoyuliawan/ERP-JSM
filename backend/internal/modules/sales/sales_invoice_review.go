package sales

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/finance"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/sales/store"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/platform/db"
)

// LastPrice is the unit price an Item, sold in Unit, was billed at on the latest POSTED Faktur
// Penjualan of a Customer. It is only ever offered, never filled in.
type LastPrice struct {
	ItemID        uuid.UUID
	Unit          string
	UnitPrice     decimal.Decimal
	InvoiceID     uuid.UUID
	InvoiceNumber string
	InvoiceDate   time.Time
}

// ReviewedInvoice is another invoice a review names: by its number, or its draft code while it has none.
type ReviewedInvoice struct {
	ID          uuid.UUID
	Code        string
	InvoiceDate time.Time
}

// PriceDifference is a line billed at another price than the Item was the last time.
type PriceDifference struct {
	LineNo    int32
	ItemName  string
	UnitPrice decimal.Decimal
	LastPrice decimal.Decimal
	// Percent is the change from LastPrice, at one decimal, negative for a lower price; nil when
	// LastPrice is 0, which no percentage describes.
	Percent *decimal.Decimal
	Invoice ReviewedInvoice
}

// DepositTaxDifference is a deducted Uang Muka Pelanggan billed on another DPP ratio or PPN rate than
// LineNos of the invoice, which all have one Tax Code. The Laporan PPN takes the deposit's DPP off the
// invoice's, so it then shows a wrong DPP (#509).
type DepositTaxDifference struct {
	CustomerDepositID uuid.UUID
	Number            string
	TaxCode           string
	LineTaxCode       string
	LineNos           []int32
}

// SalesInvoiceReview is what is odd, and what is in order, about a SUBMITTED Faktur Penjualan.
type SalesInvoiceReview struct {
	PeriodOpen           bool
	CustomerNPWPRecorded bool
	// POMissingUsual marks an invoice without a No. PO where the Customer's latest billed ones all
	// carry one (an assumption, not yet confirmed by Finance).
	POMissingUsual   bool
	PriceDifferences []PriceDifference
	// POUsed are the other invoices of the Customer with the same No. PO, apart from Duplicates.
	POUsed []ReviewedInvoice
	// Duplicates have the same No. PO, Total and month as well.
	Duplicates            []ReviewedInvoice
	DepositTaxDifferences []DepositTaxDifference
}

// usualPOInvoices is how many of the latest billed invoices have to carry a No. PO before one without is noted.
const usualPOInvoices = 3

func (s *service) LastPrices(ctx context.Context, customerID uuid.UUID) ([]LastPrice, error) {
	lines, err := s.q.ListLastPriceLines(ctx, customerID)
	if err != nil {
		return nil, fmt.Errorf("list last prices: %w", err)
	}
	// The lines come in order, so the first of an Item and unit is the one offered.
	prices := make([]LastPrice, 0, len(lines))
	for i, l := range lines {
		if i > 0 && l.ItemID == lines[i-1].ItemID && l.Unit == lines[i-1].Unit {
			continue
		}
		prices = append(prices, LastPrice{
			ItemID: l.ItemID, Unit: l.Unit, UnitPrice: l.UnitPrice,
			InvoiceID: l.InvoiceID, InvoiceNumber: l.Number, InvoiceDate: l.InvoiceDate,
		})
	}
	return prices, nil
}

func (s *service) ReviewSalesInvoice(ctx context.Context, id uuid.UUID) (SalesInvoiceReview, error) {
	var review SalesInvoiceReview
	// One snapshot, so what is compared with stood together.
	err := db.ReadSnapshot(ctx, s.pool, func(tx pgx.Tx) error {
		q := s.q.WithTx(tx)
		invoice, err := q.GetSalesInvoice(ctx, store.GetSalesInvoiceParams{ID: id, Kind: string(JournalSourceSalesInvoice)})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSalesInvoiceNotFound
		}
		if err != nil {
			return fmt.Errorf("read sales invoice: %w", err)
		}
		if invoice.Status != string(finance.DocumentSubmitted) {
			return ErrVersionConflict
		}
		review.CustomerNPWPRecorded = invoice.BilledNpwp != nil
		if review.PeriodOpen, err = s.finance.PeriodOpenOn(ctx, tx, invoice.InvoiceDate); err != nil {
			return err
		}
		lines, err := q.ListSalesInvoiceLines(ctx, id)
		if err != nil {
			return fmt.Errorf("read sales invoice lines: %w", err)
		}
		if review.PriceDifferences, err = s.priceDifferences(ctx, q, lines, invoice.CustomerID); err != nil {
			return err
		}
		if review.DepositTaxDifferences, err = s.depositTaxDifferences(ctx, q, id, lines); err != nil {
			return err
		}
		return reviewReference(ctx, q, invoice, &review)
	})
	if err != nil {
		return SalesInvoiceReview{}, fmt.Errorf("review sales invoice: %w", err)
	}
	return review, nil
}

// depositTaxDifferences compares the Tax Code of each deducted deposit with that of every line that
// bears PPN, and answers one difference per deposit and line Tax Code.
func (s *service) depositTaxDifferences(
	ctx context.Context, q *store.Queries, id uuid.UUID, lines []store.ListSalesInvoiceLinesRow,
) ([]DepositTaxDifference, error) {
	deposits, err := q.ListDeductedDepositTaxCodes(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read the tax codes of the deducted deposits: %w", err)
	}
	if len(deposits) == 0 {
		return nil, nil
	}
	taxCodeIDs := make([]*uuid.UUID, 0, len(deposits)+len(lines))
	for _, d := range deposits {
		taxCodeIDs = append(taxCodeIDs, &d.TaxCodeID)
	}
	for _, l := range lines {
		taxCodeIDs = append(taxCodeIDs, l.TaxCodeID)
	}
	taxCodes, err := taxCodesOfDeposits(ctx, s.finance, taxCodeIDs)
	if err != nil {
		return nil, err
	}
	var differences []DepositTaxDifference
	for _, d := range deposits {
		deposit := taxCodes[d.TaxCodeID]
		// Where the next line of a Tax Code already noted for this deposit goes.
		noted := map[uuid.UUID]int{}
		for _, l := range lines {
			line := taxCodes[valueOfID(l.TaxCodeID)]
			// A line without PPN has no DPP in the Laporan PPN to take anything off.
			if !line.PPNRate.IsPositive() || sameDPPAndPPN(deposit.TaxRule, line.TaxRule) {
				continue
			}
			i, found := noted[line.ID]
			if !found {
				i = len(differences)
				noted[line.ID] = i
				differences = append(differences, DepositTaxDifference{
					CustomerDepositID: d.CustomerDepositID, Number: d.Number, TaxCode: deposit.Code, LineTaxCode: line.Code,
				})
			}
			differences[i].LineNos = append(differences[i].LineNos, l.LineNo)
		}
	}
	return differences, nil
}

// sameDPPAndPPN is whether two Tax Codes make the same DPP and PPN of one value, whatever their names
// and however their DPP ratio is written.
func sameDPPAndPPN(a, b finance.TaxRule) bool {
	return int64(a.DPPNumerator)*int64(b.DPPDenominator) == int64(b.DPPNumerator)*int64(a.DPPDenominator) &&
		a.PPNRate.Equal(b.PPNRate)
}

func (s *service) priceDifferences(
	ctx context.Context, q *store.Queries, lines []store.ListSalesInvoiceLinesRow, customerID uuid.UUID,
) ([]PriceDifference, error) {
	last, err := q.ListLastPriceLines(ctx, customerID)
	if err != nil {
		return nil, fmt.Errorf("list last prices: %w", err)
	}
	type sold struct {
		item uuid.UUID
		unit string
	}
	billed := map[sold][]store.ListLastPriceLinesRow{}
	for _, l := range last {
		key := sold{l.ItemID, l.Unit}
		billed[key] = append(billed[key], l)
	}
	var differences []PriceDifference
	var itemIDs []uuid.UUID
	for _, l := range lines {
		// An incomplete line has no price to compare.
		if !l.Amount.Valid {
			continue
		}
		itemID, price := valueOfID(l.ItemID), l.UnitPrice.Decimal
		before := billed[sold{itemID, l.Unit}]
		// An invoice that bills one Item at two prices is not odd at either of them.
		if len(before) == 0 || slices.ContainsFunc(before, func(b store.ListLastPriceLinesRow) bool { return b.UnitPrice.Equal(price) }) {
			continue
		}
		offered := before[0]
		difference := PriceDifference{
			LineNo: l.LineNo, UnitPrice: price, LastPrice: offered.UnitPrice,
			Invoice: ReviewedInvoice{ID: offered.InvoiceID, Code: offered.Number, InvoiceDate: offered.InvoiceDate},
		}
		if !offered.UnitPrice.IsZero() {
			percent := price.Sub(offered.UnitPrice).Mul(decimal.NewFromInt(100)).DivRound(offered.UnitPrice, 1)
			difference.Percent = &percent
		}
		differences = append(differences, difference)
		itemIDs = append(itemIDs, itemID)
	}
	items, err := s.core.ItemRefs(ctx, itemIDs)
	if err != nil {
		return nil, fmt.Errorf("resolve items: %w", err)
	}
	for i := range differences {
		differences[i].ItemName = items[itemIDs[i]].Name
	}
	return differences, nil
}

// reviewReference fills what the No. PO of invoice says: that one is missing, or that another of the
// Customer's invoices names it too.
func reviewReference(ctx context.Context, q *store.Queries, invoice store.GetSalesInvoiceRow, review *SalesInvoiceReview) error {
	if invoice.CustomerReference == nil {
		latest, err := q.ListLatestPostedReferences(ctx, store.ListLatestPostedReferencesParams{CustomerID: invoice.CustomerID, Latest: usualPOInvoices})
		if err != nil {
			return fmt.Errorf("read latest references: %w", err)
		}
		review.POMissingUsual = len(latest) == usualPOInvoices && !slices.Contains(latest, nil)
		return nil
	}
	same, err := q.ListInvoicesWithReference(ctx, store.ListInvoicesWithReferenceParams{
		CustomerID: invoice.CustomerID, ID: invoice.ID, CustomerReference: *invoice.CustomerReference,
	})
	if err != nil {
		return fmt.Errorf("read invoices with the same reference: %w", err)
	}
	month := func(t time.Time) string { return t.Format("2006-01") }
	for _, other := range same {
		named := ReviewedInvoice{ID: other.ID, Code: other.DraftCode, InvoiceDate: other.InvoiceDate}
		if other.Number != nil {
			named.Code = *other.Number
		}
		if other.Total.Equal(invoice.Total) && month(other.InvoiceDate) == month(invoice.InvoiceDate) {
			review.Duplicates = append(review.Duplicates, named)
		} else {
			review.POUsed = append(review.POUsed, named)
		}
	}
	return nil
}
