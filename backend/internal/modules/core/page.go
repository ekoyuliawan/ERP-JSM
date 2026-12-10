package core

import "math"

// Page selects one page of a paged list. Number counts from 1.
type Page struct {
	Number int
	Size   int
}

// Offset is how many items come before this page. A page far beyond any data saturates
// instead of overflowing, and simply yields no items.
func (p Page) Offset() int64 {
	if p.Number <= 1 || p.Size <= 0 {
		return 0
	}
	if int64(p.Number-1) > math.MaxInt64/int64(p.Size) {
		return math.MaxInt64
	}
	return int64(p.Number-1) * int64(p.Size)
}
