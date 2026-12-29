package sales

import "github.com/shopspring/decimal"

// VATCollector is whom a Customer collects PPN for: it pays the PPN of its invoices to the state
// itself (GLOSSARY: VAT Collector), so those bill only the value of the services (ADR 0025). A
// government institution and a BUMN or other collector differ in their Faktur Pajak code and in
// the value below which JSM collects the PPN after all.
type VATCollector string

const (
	VATCollectorNone       VATCollector = "NONE"
	VATCollectorGovernment VATCollector = "GOVERNMENT"
	VATCollectorOther      VATCollector = "OTHER"
)

func (v VATCollector) valid() bool {
	return v == VATCollectorNone || v == VATCollectorGovernment || v == VATCollectorOther
}

// collectedPPN is the PPN of an invoice its Customer pays to the state, when it collects it: the
// invoice's PPN less what its deducted Uang Muka already carried.
func collectedPPN(collected bool, totalPPN, depositPPN decimal.Decimal) decimal.Decimal {
	if !collected {
		return decimal.Zero
	}
	return totalPPN.Sub(depositPPN)
}
