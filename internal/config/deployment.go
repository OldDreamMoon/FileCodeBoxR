package config

import (
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
)

// NormalizeBasePath accepts one unambiguous deployment prefix. Proxies must
// preserve this prefix; /health remains the root-level operational endpoint.
func NormalizeBasePath(value string) (string, error) {
	if value == "" || value == "/" {
		return "/", nil
	}
	if !strings.HasPrefix(value, "/") || len(value) > 256 {
		return "", fmt.Errorf("base_path 必须是 / 或以 / 开始的部署前缀")
	}
	for _, part := range strings.Split(strings.TrimSuffix(value[1:], "/"), "/") {
		if part == "" || part == "." || part == ".." {
			return "", fmt.Errorf("base_path 不能包含空段或点路径")
		}
		for _, char := range part {
			if !(char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z' || char >= '0' && char <= '9' || strings.ContainsRune("-._~", char)) {
				return "", fmt.Errorf("base_path 只能包含字母、数字和 -._~/")
			}
		}
	}
	value = strings.TrimSuffix(value, "/") + "/"
	if value == "/health/" {
		return "", fmt.Errorf("base_path 不能占用 /health 探针")
	}
	return value, nil
}

// AppPath joins a validated prefix and an application-owned relative path.
// It must not be used on external storage URLs.
func AppPath(basePath, path string) string {
	if basePath == "" {
		basePath = "/"
	}
	return basePath + strings.TrimPrefix(path, "/")
}

func NormalizeSiteURL(value string) (string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	invalid := fmt.Errorf("site_url 必须是无账号、路径、查询或片段的 HTTP/HTTPS 地址，例如 https://files.example.com:8443")
	if strings.ContainsAny(value, "\\%?#\r\n\t ") || len(value) > 2048 {
		return "", invalid
	}
	u, err := url.Parse(value)
	if err != nil || u.User != nil || u.Opaque != "" || u.Host == "" || u.Path != "" && u.Path != "/" {
		return "", invalid
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", invalid
	}
	host := strings.ToLower(u.Hostname())
	if host == "" || strings.HasSuffix(u.Host, ":") {
		return "", invalid
	}
	if net.ParseIP(host) == nil {
		for _, label := range strings.Split(strings.TrimSuffix(host, "."), ".") {
			if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
				return "", invalid
			}
			for _, char := range label {
				if !(char >= 'a' && char <= 'z' || char >= '0' && char <= '9' || char == '-') {
					return "", invalid
				}
			}
		}
	}
	port := u.Port()
	if port != "" {
		number, err := strconv.Atoi(port)
		if err != nil || number < 1 || number > 65535 {
			return "", invalid
		}
		port = strconv.Itoa(number)
		if scheme == "http" && port == "80" || scheme == "https" && port == "443" {
			port = ""
		}
	}
	if port != "" {
		host = net.JoinHostPort(host, port)
	} else if strings.Contains(host, ":") {
		host = "[" + host + "]"
	}
	return scheme + "://" + host, nil
}
