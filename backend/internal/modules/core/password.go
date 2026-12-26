package core

import (
	"crypto/rand"
	"crypto/subtle"
	_ "embed" // the list of common passwords
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

// OWASP's minimum argon2id configuration. The parameters are stored inside every hash
// (PHC string format), so raising them later does not invalidate existing passwords.
const (
	argonMemoryKiB = 19 * 1024
	argonTime      = 2
	argonThreads   = 1
	argonSaltLen   = 16
	argonKeyLen    = 32
)

const (
	passwordMinChars = 12
	passwordMaxChars = 128
)

var errMalformedHash = errors.New("malformed argon2id hash")

// common_passwords.md names the list's source and licence.
//
//go:embed common_passwords.txt
var commonPasswordList string

var commonPasswords = sync.OnceValue(func() map[string]struct{} {
	listed := map[string]struct{}{}
	for password := range strings.Lines(commonPasswordList) {
		listed[strings.TrimSuffix(password, "\n")] = struct{}{}
	}
	return listed
})

// passwordProblem says why password may not become the password of the User with email and
// name, or "" when it may. Every password a person chooses is judged here (ADR 0020), the whole
// of it regardless of case.
func passwordProblem(password, email, name string) string {
	if n := utf8.RuneCountInString(password); n < passwordMinChars || n > passwordMaxChars {
		return fmt.Sprintf("harus %d–%d karakter", passwordMinChars, passwordMaxChars)
	}
	if strings.EqualFold(password, email) || strings.EqualFold(password, name) {
		return "tidak boleh sama dengan email atau nama"
	}
	if _, listed := commonPasswords()[strings.ToLower(password)]; listed {
		return "terlalu umum dipakai"
	}
	return ""
}

func hashPassword(password string) (string, error) {
	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt, argonTime, argonMemoryKiB, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemoryKiB, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key)), nil
}

func verifyPassword(password, encoded string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false, errMalformedHash
	}
	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, errMalformedHash
	}
	var memory, iterations uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &memory, &iterations, &threads); err != nil {
		return false, errMalformedHash
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, errMalformedHash
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false, errMalformedHash
	}
	got := argon2.IDKey([]byte(password), salt, iterations, memory, threads, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// A Temporary Password is read out or copied, so it leaves out the characters that pass for one
// another (0 and o, 1 and l) and stands in groups. 32 characters make each byte's choice even.
const (
	temporaryAlphabet  = "abcdefghijkmnpqrstuvwxyz23456789"
	temporaryGroups    = 4
	temporaryGroupSize = 4
)

// newTemporaryPassword is 16 random characters of temporaryAlphabet: 80 bits.
func newTemporaryPassword() (string, error) {
	random := make([]byte, temporaryGroups*temporaryGroupSize)
	if _, err := rand.Read(random); err != nil {
		return "", fmt.Errorf("generate temporary password: %w", err)
	}
	var password strings.Builder
	for i, b := range random {
		if i > 0 && i%temporaryGroupSize == 0 {
			password.WriteByte('-')
		}
		password.WriteByte(temporaryAlphabet[int(b)%len(temporaryAlphabet)])
	}
	return password.String(), nil
}

// dummyHash is verified against when the email is unknown, so an unknown email costs the
// same time as a wrong password and response timing does not reveal registered emails.
var dummyHash = sync.OnceValues(func() (string, error) {
	return hashPassword("dummy password for unknown emails")
})
