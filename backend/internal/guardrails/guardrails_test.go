// Package guardrails_test proves that the lint rules in .golangci.yml actually reject
// what coding-standards.md forbids. Each violation in testdata/fixturemod is preceded by a
// "// want: <linter>" line; the test requires the reported issues to match those markers
// exactly, so a rule that stops firing and a rule that fires on allowed code both fail.
package guardrails_test

import (
	"bufio"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

type finding struct {
	File   string
	Line   int
	Linter string
}

func (f finding) String() string {
	return f.File + ":" + strconv.Itoa(f.Line) + " " + f.Linter
}

func TestLintRulesRejectFixtureViolations(t *testing.T) {
	bin, err := exec.LookPath("golangci-lint")
	if err != nil {
		t.Fatalf("golangci-lint must be on PATH to verify the guardrails: %v", err)
	}
	config, err := filepath.Abs(filepath.Join("..", "..", ".golangci.yml"))
	if err != nil {
		t.Fatal(err)
	}
	fixture, err := filepath.Abs(filepath.Join("testdata", "fixturemod"))
	if err != nil {
		t.Fatal(err)
	}

	want := expectedFindings(t, fixture)
	got := runLinter(t, bin, config, fixture)
	got = relativeTo(t, filepath.Dir(config), fixture, got)

	for _, f := range want {
		if !slices.Contains(got, f) {
			t.Errorf("rule did not fire: want %s", f)
		}
	}
	for _, f := range got {
		if !slices.Contains(want, f) {
			t.Errorf("unexpected finding: %s", f)
		}
	}
}

func expectedFindings(t *testing.T, root string) []finding {
	t.Helper()
	var want []finding
	err := filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || filepath.Ext(path) != ".go" {
			return err
		}
		file, err := os.Open(path)
		if err != nil {
			return err
		}
		defer func() { _ = file.Close() }()

		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		scanner := bufio.NewScanner(file)
		for line := 1; scanner.Scan(); line++ {
			text := strings.TrimSpace(scanner.Text())
			if linter, ok := strings.CutPrefix(text, "// want: "); ok {
				want = append(want, finding{File: filepath.ToSlash(rel), Line: line + 1, Linter: linter})
			}
		}
		return scanner.Err()
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(want) == 0 {
		t.Fatal("fixture has no // want: markers")
	}
	return want
}

type report struct {
	Issues []struct {
		FromLinter string
		Pos        struct {
			Filename string
			Line     int
		}
	}
}

func runLinter(t *testing.T, bin, config, dir string) []finding {
	t.Helper()
	out := filepath.Join(t.TempDir(), "report.json")
	cmd := exec.CommandContext(t.Context(), bin, "run",
		"--config", config,
		// Another golangci-lint run on this machine (scripts/verify.sh, a parallel session) must
		// not fail this one with "parallel golangci-lint is running".
		"--allow-parallel-runners",
		"--output.json.path", out,
		"--output.text.path", os.DevNull,
		"./...",
	)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GOWORK=off", "GOFLAGS=-mod=mod")
	stderr, err := cmd.CombinedOutput()
	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("golangci-lint failed to run: %v\n%s", err, stderr)
	}

	raw, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("read lint report: %v\n%s", err, stderr)
	}
	var r report
	if err := json.Unmarshal(raw, &r); err != nil {
		t.Fatalf("decode lint report: %v", err)
	}
	got := make([]finding, 0, len(r.Issues))
	for _, is := range r.Issues {
		got = append(got, finding{File: filepath.ToSlash(is.Pos.Filename), Line: is.Pos.Line, Linter: is.FromLinter})
	}
	return got
}

// relativeTo rewrites findings, which golangci-lint v2 reports relative to the config
// file's directory, to be relative to the fixture root like the markers are.
func relativeTo(t *testing.T, configDir, fixture string, findings []finding) []finding {
	t.Helper()
	out := make([]finding, 0, len(findings))
	for _, f := range findings {
		rel, err := filepath.Rel(fixture, filepath.Join(configDir, filepath.FromSlash(f.File)))
		if err != nil {
			t.Fatal(err)
		}
		f.File = filepath.ToSlash(rel)
		out = append(out, f)
	}
	return out
}
