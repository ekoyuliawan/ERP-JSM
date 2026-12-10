package core

// want: nolintlint
var unexplained float64 //nolint:forbidigo

// want: nolintlint
var unspecific float64 //nolint // fixture: a reason without naming the linter is rejected

var explained float64 //nolint:forbidigo // fixture: an explained exception is accepted

var (
	_ = unexplained
	_ = unspecific
	_ = explained
)
