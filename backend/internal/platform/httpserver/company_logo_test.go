package httpserver_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"maps"
	"net/http"
	"slices"
	"strings"
	"testing"
)

const logoPath = "/api/v1/company-settings/logo"

// testPNG is a small picture drawn here: the client's own logo never enters this repository.
func testPNG(t *testing.T, width, height int) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewGray(image.Rect(0, 0, width, height))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func testJPEG(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewGray(image.Rect(0, 0, 8, 4)), nil); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// paddedPNG is a valid PNG of exactly size bytes: an ancillary chunk before IEND holds the rest.
func paddedPNG(t *testing.T, size int) []byte {
	t.Helper()
	const chunkFrame, iendSize = 12, 12
	base := testPNG(t, 2, 2)
	pad := size - len(base) - chunkFrame
	chunk := binary.BigEndian.AppendUint32(nil, uint32(pad)) //nolint:gosec // a few MB at most
	body := append([]byte("teSt"), make([]byte, pad)...)
	chunk = append(chunk, body...)
	chunk = binary.BigEndian.AppendUint32(chunk, crc32.ChecksumIEEE(body))
	out := append([]byte{}, base[:len(base)-iendSize]...)
	out = append(out, chunk...)
	return append(out, base[len(base)-iendSize:]...)
}

// sendBytes sends a body as it is, under a Content-Type the server is not to believe.
func sendBytes(t *testing.T, method, url string, content []byte, contentType string, cookies ...*http.Cookie) response {
	t.Helper()
	req, err := http.NewRequestWithContext(context.Background(), method, url, bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Origin", appOrigin)
	for _, c := range cookies {
		req.AddCookie(c)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return response{status: res.StatusCode, header: res.Header, body: raw}
}

func putLogo(t *testing.T, s served, content []byte) response {
	t.Helper()
	return sendBytes(t, http.MethodPut, s.srv.URL+logoPath, content, "application/octet-stream", s.admin)
}

func getLogo(t *testing.T, baseURL string, cookies ...*http.Cookie) response {
	t.Helper()
	return call(t, http.MethodGet, baseURL+logoPath, nil, cookies...)
}

func logoVersion(t *testing.T, s served) string {
	t.Helper()
	version := readMe(t, s.srv.URL, s.admin).Company.LogoVersion
	if version == nil {
		return ""
	}
	return *version
}

func TestCompanyLogoIsServedByteForByteToEverySignedInUser(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "penjualan@jsm.co.id", map[string][]string{"Penjualan": {"sales_invoice.read"}})
	if got := logoVersion(t, in); got != "" {
		t.Fatalf("logo version before any upload = %q, want none", got)
	}
	if res := getLogo(t, in.srv.URL, in.admin); res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
		t.Fatalf("GET without a logo: status %d body %s, want 404 NOT_FOUND", res.status, res.body)
	}
	uploaded := testPNG(t, 40, 20)

	if res := putLogo(t, in, uploaded); res.status != http.StatusNoContent {
		t.Fatalf("upload: status %d body %s, want 204", res.status, res.body)
	}

	res := getLogo(t, in.srv.URL, loginAs(t, in.srv.URL, "penjualan@jsm.co.id"))
	if res.status != http.StatusOK || !bytes.Equal(res.body, uploaded) {
		t.Fatalf("GET logo: status %d, %d bytes, want 200 and the %d uploaded", res.status, len(res.body), len(uploaded))
	}
	if got := res.header.Get("Content-Type"); got != "image/png" {
		t.Errorf("Content-Type = %q, want image/png", got)
	}
	if got := res.header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if logoVersion(t, in) == "" {
		t.Error("me carries no logo version after an upload")
	}
}

func TestReplacingAndRemovingTheCompanyLogoChangesItsVersionOnly(t *testing.T) {
	in := newInstance(t)
	if res := putLogo(t, in, testPNG(t, 40, 20)); res.status != http.StatusNoContent {
		t.Fatalf("upload: status %d body %s", res.status, res.body)
	}
	first := logoVersion(t, in)
	replacement := testJPEG(t)

	// The type is read from the file, not from what the request calls it.
	res := sendBytes(t, http.MethodPut, in.srv.URL+logoPath, replacement, "image/png", in.admin)
	if res.status != http.StatusNoContent {
		t.Fatalf("replace: status %d body %s", res.status, res.body)
	}

	got := getLogo(t, in.srv.URL, in.admin)
	if !bytes.Equal(got.body, replacement) || got.header.Get("Content-Type") != "image/jpeg" {
		t.Errorf("GET after replacing: %d bytes of %q, want the JPEG", len(got.body), got.header.Get("Content-Type"))
	}
	if second := logoVersion(t, in); second == "" || second == first {
		t.Errorf("version after replacing = %q, first %q, want a new one", second, first)
	}

	for range 2 { // Removing what is already gone is no failure.
		res := call(t, http.MethodDelete, in.srv.URL+logoPath, nil, in.admin)
		if res.status != http.StatusNoContent {
			t.Fatalf("remove: status %d body %s, want 204", res.status, res.body)
		}
	}
	if res := getLogo(t, in.srv.URL, in.admin); res.status != http.StatusNotFound {
		t.Errorf("GET after removing: status %d, want 404", res.status)
	}
	if got := logoVersion(t, in); got != "" {
		t.Errorf("version after removing = %q, want none", got)
	}
	// The logo has a version of its own: the form of the other fields stays current.
	if got := readSettings(t, in.srv.URL, in.admin).Version; got != 1 {
		t.Errorf("Company Settings version = %d, want 1", got)
	}
}

func TestCompanyLogoRefusesWhatIsNotASmallPNGOrJPEG(t *testing.T) {
	in := newInstance(t)
	if res := putLogo(t, in, paddedPNG(t, 1<<20)); res.status != http.StatusNoContent {
		t.Fatalf("exactly 1 MB: status %d body %s, want 204", res.status, res.body)
	}
	if res := putLogo(t, in, testPNG(t, 4000, 1)); res.status != http.StatusNoContent {
		t.Fatalf("a side of 4000 pixels: status %d body %s, want 204", res.status, res.body)
	}
	kept := getLogo(t, in.srv.URL, in.admin).body

	for name, refused := range map[string]struct {
		content []byte
		says    string
	}{
		"nothing":            {nil, "PNG atau JPEG"},
		"one byte over 1 MB": {paddedPNG(t, 1<<20+1), "1 MB"},
		"far over 1 MB":      {paddedPNG(t, 3<<20), "1 MB"},
		"SVG":                {[]byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), "PNG atau JPEG"},
		"text named .png":    {[]byte("bukan gambar"), "PNG atau JPEG"},
		"GIF":                {[]byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"), "PNG atau JPEG"},
		"too wide":           {testPNG(t, 4001, 1), "4.000 piksel"},
		"too tall":           {testPNG(t, 1, 4001), "4.000 piksel"},
	} {
		res := putLogo(t, in, refused.content)

		if res.status != http.StatusUnprocessableEntity || res.problemCode(t) != "VALIDATION_FAILED" {
			t.Errorf("%s: status %d body %s, want 422 VALIDATION_FAILED", name, res.status, res.body)
			continue
		}
		if fields := res.invalidFields(t); !slices.Equal(fields, []string{"logo"}) {
			t.Errorf("%s: invalid fields %v, want [logo]", name, fields)
		}
		if !strings.Contains(string(res.body), refused.says) {
			t.Errorf("%s: body %s does not name the limit %q", name, res.body, refused.says)
		}
	}

	if !bytes.Equal(getLogo(t, in.srv.URL, in.admin).body, kept) {
		t.Error("a refused upload changed the logo")
	}
}

func TestChangingTheCompanyLogoNeedsTheUpdatePermission(t *testing.T) {
	in := newInstance(t)
	grantUser(t, in.Pool, "keuangan@jsm.co.id", map[string][]string{"Pembaca": {"company_settings.read"}})
	reader := loginAs(t, in.srv.URL, "keuangan@jsm.co.id")
	url := in.srv.URL + logoPath

	put := sendBytes(t, http.MethodPut, url, testPNG(t, 4, 4), "image/png", reader)
	if put.status != http.StatusForbidden || put.problemCode(t) != "PERMISSION_DENIED" {
		t.Errorf("PUT by a reader: status %d body %s, want 403 PERMISSION_DENIED", put.status, put.body)
	}
	if res := call(t, http.MethodDelete, url, nil, reader); res.status != http.StatusForbidden {
		t.Errorf("DELETE by a reader: status %d, want 403", res.status)
	}
	for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		if res := sendBytes(t, method, url, nil, "application/octet-stream"); res.status != http.StatusUnauthorized {
			t.Errorf("%s without a Session: status %d, want 401", method, res.status)
		}
	}
}

// Before anyone signs in the server tells the company's name and logo, and nothing else of it.
func TestSignInBrandNeedsNoSessionAndTellsOnlyTheNameAndTheLogo(t *testing.T) {
	in := newInstance(t)
	update := validUpdate(1)
	update.SignatoryName, update.Phone, update.Email = "Budi Santoso", "021-555 0101", "keuangan@jsm.co.id"
	update.PaymentInstructions = "Transfer ke BCA 123-456-7890"
	if res := call(t, http.MethodPut, in.srv.URL+"/api/v1/company-settings", update, in.admin); res.status != http.StatusOK {
		t.Fatalf("save: status %d body %s", res.status, res.body)
	}
	brandURL, pictureURL := in.srv.URL+"/api/v1/sign-in-brand", in.srv.URL+"/api/v1/sign-in-brand/logo"
	brand := func() map[string]string {
		t.Helper()
		res := call(t, http.MethodGet, brandURL, nil)
		if res.status != http.StatusOK {
			t.Fatalf("GET brand: status %d body %s, want 200", res.status, res.body)
		}
		var told map[string]string
		if err := json.Unmarshal(res.body, &told); err != nil {
			t.Fatalf("GET brand: %v in %s", err, res.body)
		}
		return told
	}

	if got, want := brand(), map[string]string{"legal_name": update.LegalName}; !maps.Equal(got, want) {
		t.Fatalf("brand without a logo = %v, want %v", got, want)
	}
	if res := call(t, http.MethodGet, pictureURL, nil); res.status != http.StatusNotFound || res.problemCode(t) != "NOT_FOUND" {
		t.Fatalf("logo before any upload: status %d body %s, want 404 NOT_FOUND", res.status, res.body)
	}
	uploaded := testPNG(t, 40, 20)
	if res := putLogo(t, in, uploaded); res.status != http.StatusNoContent {
		t.Fatalf("upload: status %d body %s", res.status, res.body)
	}

	want := map[string]string{"legal_name": update.LegalName, "logo_version": logoVersion(t, in)}
	if got := brand(); !maps.Equal(got, want) {
		t.Errorf("brand = %v, want %v", got, want)
	}
	res := call(t, http.MethodGet, pictureURL, nil)
	if res.status != http.StatusOK || !bytes.Equal(res.body, uploaded) {
		t.Fatalf("GET logo: status %d, %d bytes, want 200 and the %d uploaded", res.status, len(res.body), len(uploaded))
	}
	if got := res.header.Get("Content-Type"); got != "image/png" {
		t.Errorf("Content-Type = %q, want image/png", got)
	}
	if got := res.header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
}

func TestCompanySignatoryAndContactAreSavedAndHeadEveryUsersPrints(t *testing.T) {
	in := newInstance(t)
	update := validUpdate(1)
	update.SignatoryName = "  Budi Santoso "
	update.SignatoryTitle = "Manajer Keuangan"
	update.SigningCity = "Bekasi"
	update.Phone = "021-555 0101"
	update.Email = "keuangan@jsm.co.id"
	url := in.srv.URL + "/api/v1/company-settings"

	if res := call(t, http.MethodPut, url, update, in.admin); res.status != http.StatusOK {
		t.Fatalf("save: status %d body %s", res.status, res.body)
	}

	saved := readSettings(t, in.srv.URL, in.admin)
	company := readMe(t, in.srv.URL, in.admin).Company
	for name, pair := range map[string][3]*string{
		"signatory_name":  {saved.SignatoryName, company.SignatoryName, new("Budi Santoso")},
		"signatory_title": {saved.SignatoryTitle, company.SignatoryTitle, new("Manajer Keuangan")},
		"signing_city":    {saved.SigningCity, company.SigningCity, new("Bekasi")},
		"phone":           {saved.Phone, company.Phone, new("021-555 0101")},
		"email":           {saved.Email, company.Email, new("keuangan@jsm.co.id")},
	} {
		for _, got := range pair[:2] {
			if got == nil || *got != *pair[2] {
				t.Errorf("%s = %v, want %q in the settings and in me", name, got, *pair[2])
			}
		}
	}

	// The key of the other fields holds for these too.
	stale := validUpdate(1)
	stale.Phone = "000"
	if res := call(t, http.MethodPut, url, stale, in.admin); res.status != http.StatusConflict {
		t.Fatalf("stale version: status %d, want 409", res.status)
	}

	if res := call(t, http.MethodPut, url, validUpdate(2), in.admin); res.status != http.StatusOK {
		t.Fatalf("clear: status %d body %s", res.status, res.body)
	}
	cleared := readMe(t, in.srv.URL, in.admin).Company
	for _, got := range []*string{cleared.SignatoryName, cleared.SignatoryTitle, cleared.SigningCity, cleared.Phone, cleared.Email} {
		if got != nil {
			t.Errorf("a cleared field is still %q", *got)
		}
	}
}

func TestCompanySignatoryAndContactHaveLimits(t *testing.T) {
	in := newInstance(t)
	update := validUpdate(1)
	long := strings.Repeat("é", 101)
	update.SignatoryName, update.SignatoryTitle, update.SigningCity, update.Phone = long, long, long, long
	update.Email = "bukan email"

	res := call(t, http.MethodPut, in.srv.URL+"/api/v1/company-settings", update, in.admin)

	got := res.invalidFields(t)
	slices.Sort(got)
	want := []string{"email", "phone", "signatory_name", "signatory_title", "signing_city"}
	if !slices.Equal(got, want) {
		t.Errorf("invalid fields %v, want %v; body %s", got, want, res.body)
	}
}
