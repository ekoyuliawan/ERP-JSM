package core

// want: nolintlint
var unexplained float64 //nolint:forbidigo

var explained float64 //nolint:forbidigo // fixture: an explained exception is accepted

var (
	_ = unexplained
	_ = explained
)
