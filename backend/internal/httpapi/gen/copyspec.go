//go:build ignore

// copyspec copies the API contract into this package for go:embed (see generate.go).
//
//	go run copyspec.go SRC DST
package main

import (
	"log"
	"os"
)

func main() {
	if len(os.Args) != 3 {
		log.Fatal("usage: go run copyspec.go SRC DST")
	}
	data, err := os.ReadFile(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}
	if err := os.WriteFile(os.Args[2], data, 0o644); err != nil {
		log.Fatal(err)
	}
}
