package finance

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/moov-io/iso4217"
	"github.com/shopspring/decimal"
)

// CurrencyOf is the ISO 4217 currency code, with its minor unit, e.g. for a module that
// rounds amounts in it. The minor unit comes from ISO 4217 rather than CLDR
// (golang.org/x/text): CLDR gives IDR no decimals because cash has no sen, but the ledger
// keeps the ISO 4217 two, and rounding to whole rupiah belongs to tax documents.
func CurrencyOf(code string) (Currency, error) {
	cc, ok := iso4217.Lookup(code)
	if !ok {
		return Currency{}, fmt.Errorf("currency %q is not in ISO 4217", code)
	}
	return Currency{Code: cc.Code, MinorUnit: int(cc.DecimalPlaces)}, nil
}

func (s *service) DocumentCurrency(ctx context.Context, tx pgx.Tx) (DocumentCurrency, error) {
	code, err := s.core.BaseCurrencyCode(ctx, tx)
	if err != nil {
		return DocumentCurrency{}, err
	}
	currency, err := CurrencyOf(code)
	if err != nil {
		return DocumentCurrency{}, err
	}
	// Until multi-currency (ADR 0003, Phase 2) every document is in the Base Currency, whose
	// rate to itself is 1. This is the one place that rate is written.
	return DocumentCurrency{Currency: currency, ExchangeRate: decimal.NewFromInt(1)}, nil
}
