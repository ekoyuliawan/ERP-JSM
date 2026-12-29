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
	Duplicates []ReviewedInvoice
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
		if review.PriceDifferences, err = s.priceDifferences(ctx, q, id, invoice.CustomerID); err != nil {
			return err
		}
		return reviewReference(ctx, q, invoice, &review)
	})
	if err != nil {
		return SalesInvoiceReview{}, fmt.Errorf("review sales invoice: %w", err)
	}
	return review, nil
}

func (s *service) priceDifferences(ctx context.Context, q *store.Queries, id, customerID uuid.UUID) ([]PriceDifference, error) {
	lines, err := q.ListSalesInvoiceLines(ctx, id)
	if err != nil {
		return nil, fmt.Errorf("read sales invoice lines: %w", err)
	}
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
