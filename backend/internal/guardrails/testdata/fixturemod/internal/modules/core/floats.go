package core

import "strconv"

// want: forbidigo
var total float64

type Line struct {
	// want: forbidigo
	Qty float32
}

// want: forbidigo
func scale(rate float64) string {
	return ""
}

func parse(s string) error {
	// want: forbidigo
	_, err := strconv.ParseFloat(s, 64)
	return err
}

var (
	_ = total
	_ = Line{}
	_ = scale
	_ = parse
)
