package core

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/jpeg" // image.DecodeConfig reads the formats whose packages are imported.
	_ "image/png"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/ekoyuliawan/ERP-JSM/backend/internal/modules/core/store"
)

const (
	// MaxLogoBytes and MaxLogoSide bound the logo; the table checks the former too.
	MaxLogoBytes = 1 << 20
	MaxLogoSide  = 4000
)

// CompanyLogo is the logo as it was uploaded, with the type read from its content.
type CompanyLogo struct {
	ContentType string
	Content     []byte
}

func (s *service) CompanyLogo(ctx context.Context) (CompanyLogo, error) {
	row, err := s.q.GetCompanyLogo(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return CompanyLogo{}, NotFound("logo perusahaan belum diunggah")
	}
	if err != nil {
		return CompanyLogo{}, fmt.Errorf("read company logo: %w", err)
	}
	return CompanyLogo{ContentType: row.ContentType, Content: row.Content}, nil
}

func (s *service) SaveCompanyLogo(ctx context.Context, by uuid.UUID, content []byte) error {
	contentType, problem := logoType(content)
	if problem != "" {
		return &ValidationError{Fields: []FieldError{{Field: "logo", Message: problem}}}
	}
	err := s.q.SaveCompanyLogo(ctx, store.SaveCompanyLogoParams{
		ContentType: contentType, Content: content, UpdatedAt: s.now(), UpdatedByUserID: by,
	})
	if err != nil {
		return fmt.Errorf("save company logo: %w", err)
	}
	return nil
}

func (s *service) RemoveCompanyLogo(ctx context.Context) error {
	if err := s.q.DeleteCompanyLogo(ctx); err != nil {
		return fmt.Errorf("remove company logo: %w", err)
	}
	return nil
}

// logoType is the media type content itself declares, or why it cannot be the logo. SVG is not
// among the types, because it can carry script.
func logoType(content []byte) (contentType, problem string) {
	if len(content) > MaxLogoBytes {
		return "", "paling besar 1 MB"
	}
	const notAPicture = "harus gambar PNG atau JPEG"
	config, format, err := image.DecodeConfig(bytes.NewReader(content))
	// Other packages of the application register formats of their own, such as GIF.
	if err != nil || (format != "png" && format != "jpeg") {
		return "", notAPicture
	}
	if max(config.Width, config.Height) > MaxLogoSide {
		return "", "sisi terpanjang paling besar 4.000 piksel"
	}
	return "image/" + format, ""
}
