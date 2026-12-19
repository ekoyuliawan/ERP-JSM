// Package gen holds code generated from api/openapi.yaml. Do not edit api.gen.go or
// openapi.yaml here by hand.
package gen

// The contract is embedded as a plain copy (spec.go) rather than oapi-codegen's embedded-spec,
// a gzip blob that every change to the contract rewrites whole, so that two branches touching
// different operations conflicted in api.gen.go every time (#158, #168). A plain copy merges
// as api/openapi.yaml does. The copy lives here because go:embed cannot reach outside the
// backend module, and the image builds from backend/ alone.
//go:generate go run copyspec.go ../../../../api/openapi.yaml openapi.yaml
//go:generate go tool oapi-codegen -config config.yaml ../../../../api/openapi.yaml
