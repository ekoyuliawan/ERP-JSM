package httpserver_test

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
)

// listedNames is the names of a master list in the order it gives them, of those in only.
func listedNames(t *testing.T, w world, path string, only ...string) []string {
	t.Helper()
	res := call(t, http.MethodGet, w.srv.URL+"/api/v1/"+path, nil, w.admin)
	var page struct {
		Items []struct {
			Name string `json:"name"`
		} `json:"items"`
	}
	if err := json.Unmarshal(res.body, &page); err != nil || res.status != http.StatusOK {
		t.Fatalf("list %s: status %d body %s err %v", path, res.status, res.body, err)
	}
	var names []string
	for _, item := range page.Items {
		if slices.Contains(only, item.Name) {
			names = append(names, item.Name)
		}
	}
	return names
}

// named is body with the name the test sorts by.
func named(body map[string]any, name string) map[string]any {
	body["name"] = name
	return body
}

func TestTheMasterListsAreSortedByKodeOrNamaEitherWay(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL

	// The Kode order is the reverse of the Nama order, and the Nama order ignores case.
	const first, second = "Zulu Uji", "alfa uji"
	for code, name := range map[string]string{"UJI1": first, "UJI2": second} {
		createCostCenter(t, url, w.admin, code, name)
		createCustomer(t, url, w.admin, named(customerBody(code), name))
		createVendor(t, url, w.admin, named(vendorBody(code), name))
		createItem(t, url, w.admin, named(w.itemBody(code), name))
		createTaxCode(t, url, w.admin, named(ppn12(code), name))
		createCashAccount(t, w.served, named(pettyCash(code, w.createBankAsset(t, "11"+code[3:]+"9", name)), name))
	}

	byCode, byName := []string{first, second}, []string{second, first}
	for _, list := range []string{"cost-centers", "customers", "vendors", "items", "tax-codes", "cash-accounts"} {
		for query, want := range map[string][]string{
			"": byCode, "?sort=code": byCode, "?sort=-code": byName, "?sort=name": byName, "?sort=-name": byCode,
		} {
			if got := listedNames(t, w, list+query, first, second); !slices.Equal(got, want) {
				t.Errorf("%s%s = %v, want %v", list, query, got, want)
			}
		}
		res := call(t, http.MethodGet, url+"/api/v1/"+list+"?sort=npwp", nil, w.admin)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"sort"}) {
			t.Errorf("%s?sort=npwp: invalid fields %v, want sort; body %s", list, got, res.body)
		}
	}
}

func TestTheListsWithoutAKodeAreSortedByNamaEitherWay(t *testing.T) {
	w := newWorld(t)
	url := w.srv.URL

	const first, second = "alfa uji", "Zulu Uji"
	reader := createRole(t, url, w.admin, "Pembaca Uji", "customer.read").ID
	for i, name := range []string{second, first} {
		createPaymentTerm(t, w.served, netTerm(name, 7+i))
		addUser(t, url, w.admin, name, []string{"zulu@jsm.co.id", "alfa@jsm.co.id"}[i], reader)
	}

	for _, list := range []string{"payment-terms", "users"} {
		for query, want := range map[string][]string{
			"": {first, second}, "?sort=name": {first, second}, "?sort=-name": {second, first},
		} {
			if got := listedNames(t, w, list+query, first, second); !slices.Equal(got, want) {
				t.Errorf("%s%s = %v, want %v", list, query, got, want)
			}
		}
		res := call(t, http.MethodGet, url+"/api/v1/"+list+"?sort=code", nil, w.admin)
		if got := res.invalidFields(t); !slices.Equal(got, []string{"sort"}) {
			t.Errorf("%s?sort=code: invalid fields %v, want sort; body %s", list, got, res.body)
		}
	}
}
