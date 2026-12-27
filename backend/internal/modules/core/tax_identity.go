package core

import "strings"

// AppendTaxIdentity adds the rules the NPWP and NITKU of a party break, both optional; party
// names it, e.g. "Pelanggan".
func AppendTaxIdentity(fields []FieldError, npwp, nitku, party string) []FieldError {
	if npwp != "" && !npwpPattern.MatchString(npwp) {
		fields = append(fields, FieldError{Field: "npwp", Message: "harus 16 digit angka"})
	}
	switch {
	case nitku == "":
	case !nitkuPattern.MatchString(nitku):
		fields = append(fields, FieldError{Field: "nitku", Message: "harus 22 digit angka"})
	case npwp == "":
		fields = append(fields, FieldError{Field: "nitku", Message: "hanya dapat diisi bila NPWP diisi"})
	case !strings.HasPrefix(nitku, npwp):
		// A NITKU is the taxpayer's NPWP followed by six digits for the place of business.
		fields = append(fields, FieldError{Field: "nitku", Message: "harus diawali NPWP " + party + " ini"})
	}
	return fields
}
