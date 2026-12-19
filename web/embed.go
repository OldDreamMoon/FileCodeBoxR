//go:build !webzip

package web

import (
	"embed"
	"io/fs"
)

// Include direct asset matches explicitly: directory recursion alone omits
// Vite's underscore-prefixed CommonJS helper chunks.
//
//go:embed dist/* dist/assets/*
var distFS embed.FS

// DistFS 返回嵌入的前端 dist 根文件系统
func DistFS() (fs.FS, error) {
	return fs.Sub(distFS, "dist")
}
