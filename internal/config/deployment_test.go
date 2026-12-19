package config

import (
	"testing"
)

func TestDeploymentConfigurationRejectsAmbiguousPathsAndOrigins(t *testing.T) {
	for raw, want := range map[string]string{"": "/", "/": "/", "/box": "/box/", "/box/": "/box/", "/one/two-v2/": "/one/two-v2/"} {
		got, err := NormalizeBasePath(raw)
		if err != nil || got != want {
			t.Fatalf("base %q: %q %v", raw, got, err)
		}
	}
	for _, raw := range []string{"box", "//box", "/box//", "/../box", "/box/./", "/%2fbox", "/box\\x", "/box?q=1", "/box#x", "/health/", "/box /"} {
		if _, err := NormalizeBasePath(raw); err == nil {
			t.Errorf("ambiguous base accepted: %q", raw)
		}
	}
	for raw, want := range map[string]string{"": "", "https://Example.COM/": "https://example.com", "http://localhost:12345": "http://localhost:12345", "https://example.com:443": "https://example.com", "https://[::1]:8443": "https://[::1]:8443"} {
		got, err := NormalizeSiteURL(raw)
		if err != nil || got != want {
			t.Fatalf("origin %q: %q %v", raw, got, err)
		}
	}
	manager := NewConfigManager(nil)
	if _, err := manager.Update(map[string]interface{}{"site_url": "https://public.example:8443"}); err != nil {
		t.Fatal(err)
	}
	for _, raw := range []string{"//example.com", "javascript:alert(1)", "ftp://example.com", "https://user:pass@example.com", "https://example.com/box/", "https://example.com?", "https://example.com#", "https://example.com:0", "https://example.com:65536", "https://example.com\\@evil.example", "https://example.com/%2f"} {
		persisted := false
		_, err := manager.UpdatePersisted(map[string]interface{}{"site_url": raw}, func(_, _ *DynamicConfig) error { persisted = true; return nil })
		if err == nil || persisted || manager.Get().SiteURL != "https://public.example:8443" {
			t.Fatalf("invalid origin published: %q, error %v", raw, err)
		}
	}
}
