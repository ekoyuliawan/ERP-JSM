package core

import (
	"slices"
	"strings"
)

// The rules on what a Role other than ADMINISTRATOR may hold (ADR 0020), written here only.

// administratorOnly reports a Permission over Users, Roles or the Approval Settings. Whoever can
// shape a Role or reset a password can take any Permission, and whoever can change the Approval
// Settings can lift the check on their own work (ADR 0026), so no other Role may hold one.
func administratorOnly(p Permission) bool {
	resource, _, _ := strings.Cut(string(p), ".")
	return resource == "user" || resource == "role" || resource == "approval_settings"
}

// neededBy is the Permission a Role must also hold to hold p: the read of its resource, without
// which there is no screen to act on. A Faktur Pajak number is kept on its Sales Invoice, and a
// Vendor's on its AP Bill, as is a Bukti Potong Vendor.
func neededBy(p Permission) Permission {
	resource, _, _ := strings.Cut(string(p), ".")
	switch resource {
	case "faktur_pajak":
		resource = "sales_invoice"
	case "vendor_tax_invoice", "vendor_withholding_certificate":
		resource = "ap_bill"
	}
	return Permission(resource + ".read")
}

// rolePermissionErrors refuses, and never completes, a set of Permissions no Role may hold.
// catalog holds every Permission there is.
func rolePermissionErrors(permissions, catalog []Permission) []FieldError {
	var problems []string
	for _, p := range permissions {
		switch {
		case !slices.Contains(catalog, p):
			problems = append(problems, string(p)+" tidak dikenal")
		case administratorOnly(p):
			problems = append(problems, string(p)+" hanya untuk Role Administrator")
		case !slices.Contains(permissions, neededBy(p)):
			problems = append(problems, string(p)+" membutuhkan "+string(neededBy(p)))
		}
	}
	if len(problems) == 0 {
		return nil
	}
	return []FieldError{{Field: "permissions", Message: strings.Join(problems, "; ")}}
}
