package router_test

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"filecodebox/internal/model"
)

func TestLegacyFileFormEnforcesExactMemoryBoundary(t *testing.T) {
	for _, tc := range []struct {
		name   string
		size   int
		status int
		files  int64
	}{
		{"at boundary", 8 * 1024 * 1024, 200, 1},
		{"one byte over boundary", 8*1024*1024 + 1, 426, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := newUploadHTTPApp(t)
			if _, err := a.cfg.Update(map[string]interface{}{"upload_size": 9 * 1024 * 1024}); err != nil {
				t.Fatal(err)
			}
			tmp := t.TempDir()
			t.Setenv("TMPDIR", tmp)
			body, contentType := presignHTTPBody(t, strings.Repeat("B", tc.size), false)
			response := a.call("POST", "/share/file/", "", contentType, bytes.NewReader(body))
			if response.Code != tc.status {
				t.Fatalf("HTTP %d: %s", response.Code, response.Body.String())
			}
			if tc.status == 426 && !strings.Contains(response.Body.String(), "UPLOAD_PROTOCOL_REQUIRED") {
				t.Fatal("missing upgrade indication", response.Body.String())
			}
			var count int64
			if err := a.db.Model(&model.FileCode{}).Count(&count).Error; err != nil || count != tc.files {
				t.Fatalf("published files=%d, error=%v", count, err)
			}
			entries, err := os.ReadDir(tmp)
			if err != nil || len(entries) != 0 {
				t.Fatalf("legacy parser created disk spools: %v, %v", entries, err)
			}
		})
	}
}
