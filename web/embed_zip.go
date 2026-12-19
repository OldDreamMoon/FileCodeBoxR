//go:build webzip

package web

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"io/fs"
)

// dist.zip is generated deterministically from dist by scripts/build_go.py.
// Only the compressed copy is embedded; files are inflated as callers read them.
//
//go:embed dist.zip
var distArchive []byte

func DistFS() (fs.FS, error) {
	return zip.NewReader(bytes.NewReader(distArchive), int64(len(distArchive)))
}
