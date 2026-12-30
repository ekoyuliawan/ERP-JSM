package httpapi

import (
	"bytes"
	"context"
	"fmt"
	"io"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/httpapi/gen"
	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core"
)

func (s *Server) GetCompanyLogo(ctx context.Context, _ gen.GetCompanyLogoRequestObject) (gen.GetCompanyLogoResponseObject, error) {
	logo, err := s.core.CompanyLogo(ctx)
	if err != nil {
		return nil, err
	}
	headers := gen.GetCompanyLogo200ResponseHeaders{XContentTypeOptions: "nosniff"}
	body, size := bytes.NewReader(logo.Content), int64(len(logo.Content))
	if logo.ContentType == "image/jpeg" {
		return gen.GetCompanyLogo200ImagejpegResponse{Body: body, Headers: headers, ContentLength: size}, nil
	}
	return gen.GetCompanyLogo200ImagepngResponse{Body: body, Headers: headers, ContentLength: size}, nil
}

// GetSignInBrand answers before there is a Session, so it copies the two facts anyone may read and
// nothing else of the Company Settings.
func (s *Server) GetSignInBrand(ctx context.Context, _ gen.GetSignInBrandRequestObject) (gen.GetSignInBrandResponseObject, error) {
	settings, err := s.core.CompanySettings(ctx)
	if err != nil {
		return nil, fmt.Errorf("read company settings: %w", err)
	}
	brand := gen.GetSignInBrand200JSONResponse{LegalName: settings.LegalName}
	if settings.LogoVersion != nil {
		brand.LogoVersion = new(settings.LogoVersion.String())
	}
	return brand, nil
}

func (s *Server) GetSignInBrandLogo(ctx context.Context, _ gen.GetSignInBrandLogoRequestObject) (gen.GetSignInBrandLogoResponseObject, error) {
	logo, err := s.core.CompanyLogo(ctx)
	if err != nil {
		return nil, err
	}
	headers := gen.GetSignInBrandLogo200ResponseHeaders{XContentTypeOptions: "nosniff"}
	body, size := bytes.NewReader(logo.Content), int64(len(logo.Content))
	if logo.ContentType == "image/jpeg" {
		return gen.GetSignInBrandLogo200ImagejpegResponse{Body: body, Headers: headers, ContentLength: size}, nil
	}
	return gen.GetSignInBrandLogo200ImagepngResponse{Body: body, Headers: headers, ContentLength: size}, nil
}

func (s *Server) SaveCompanyLogo(ctx context.Context, request gen.SaveCompanyLogoRequestObject) (gen.SaveCompanyLogoResponseObject, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	// One byte past the limit is enough for the module to refuse the file.
	content, err := io.ReadAll(io.LimitReader(request.Body, core.MaxLogoBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read logo: %w", err)
	}
	if err := s.core.SaveCompanyLogo(ctx, user.ID, content); err != nil {
		return nil, err
	}
	return gen.SaveCompanyLogo204Response{}, nil
}

func (s *Server) DeleteCompanyLogo(ctx context.Context, _ gen.DeleteCompanyLogoRequestObject) (gen.DeleteCompanyLogoResponseObject, error) {
	if err := s.core.RemoveCompanyLogo(ctx); err != nil {
		return nil, err
	}
	return gen.DeleteCompanyLogo204Response{}, nil
}
