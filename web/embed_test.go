package web

import (
	"bytes"
	"embed"
	"io/fs"
	"path"
	"regexp"
	"strings"
	"testing"
)

// Keep the original bytes in tests only, so both build routes exercise the
// same filesystem contract without adding an uncompressed copy to the server.
//
//go:embed dist/* dist/assets/*
var originalDist embed.FS

func TestDistFSMatchesFrontendBuild(t *testing.T) {
	dist, err := DistFS()
	if err != nil {
		t.Fatal(err)
	}
	original, err := fs.Sub(originalDist, "dist")
	if err != nil {
		t.Fatal(err)
	}
	count := 0
	err = fs.WalkDir(original, ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			_, err := fs.ReadDir(dist, name)
			return err
		}
		want, err := fs.ReadFile(original, name)
		if err != nil {
			return err
		}
		got, err := fs.ReadFile(dist, name)
		if err != nil {
			return err
		}
		if !bytes.Equal(got, want) {
			t.Errorf("embedded asset differs: %s", name)
		}
		count++
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if count == 0 {
		t.Fatal("no frontend assets embedded")
	}
	for _, name := range []string{"../index.html", "/index.html", "assets/../../index.html"} {
		if file, err := dist.Open(name); err == nil {
			file.Close()
			t.Errorf("invalid path accepted: %q", name)
		}
	}
	t.Logf("verified %d frontend files", count)
}

func TestFrontendModuleImportsAreEmbedded(t *testing.T) {
	dist, err := DistFS()
	if err != nil {
		t.Fatal(err)
	}
	// Follow the built module graph as well as comparing file lists. A shared
	// omission from both embedding routes must not hide a broken dependency.
	imports := regexp.MustCompile(`["'](\.{1,2}/[^"']+\.js)["']`)
	checked := 0
	err = fs.WalkDir(dist, ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(name, ".js") {
			return err
		}
		body, err := fs.ReadFile(dist, name)
		if err != nil {
			return err
		}
		for _, match := range imports.FindAllSubmatch(body, -1) {
			target := path.Join(path.Dir(name), string(match[1]))
			info, err := fs.Stat(dist, target)
			if err != nil || info.IsDir() {
				t.Errorf("module %s imports missing asset %s: %v", name, target, err)
			}
			checked++
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if checked == 0 {
		t.Fatal("no built module imports were inspected")
	}
	t.Logf("verified %d module import edges", checked)
}
