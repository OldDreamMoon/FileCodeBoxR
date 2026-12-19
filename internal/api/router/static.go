package router

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"filecodebox/internal/api/handler/common"
	"filecodebox/internal/config"
	"filecodebox/pkg/response"
	"filecodebox/web"

	"filecodebox/internal/api/httpx"
	"gorm.io/gorm"
)

var staticStreamPool = sync.Pool{
	New: func() any {
		buf := make([]byte, 32*1024)
		return &buf
	},
}

func buildStaticETag(rawPath string, stat fs.FileInfo) string {
	if zf, ok := stat.Sys().(*zip.FileHeader); ok && zf != nil {
		return fmt.Sprintf(`"%x-%x"`, zf.CRC32, zf.UncompressedSize64)
	}
	return fmt.Sprintf(`"s-%x-%x"`, stat.Size(), len(rawPath))
}

func ifNoneMatchMatches(headerVal, etag string) bool {
	if headerVal == "" || etag == "" {
		return false
	}
	for _, part := range strings.Split(headerVal, ",") {
		candidate := strings.TrimSpace(part)
		candidate = strings.TrimPrefix(candidate, "W/")
		if candidate == "*" || candidate == etag {
			return true
		}
	}
	return false
}

// RegisterStaticAndSPA 注册前端静态资源、安装向导路由与 SPA 单页应用回退
func RegisterStaticAndSPA(engine *httpx.Engine, db *gorm.DB, cfgMgr *config.ConfigManager, basePaths ...string) {
	basePath := "/"
	if len(basePaths) > 0 {
		basePath = basePaths[0]
	}
	routes := engine.Group(strings.TrimSuffix(basePath, "/"))
	distFS, err := web.DistFS()
	var indexHTML []byte
	if err == nil {
		indexHTML, _ = fs.ReadFile(distFS, "index.html")
	}

	setupHandler := common.NewSetupHandler(db, cfgMgr)

	// 1. 系统初始化安装向导路由
	routes.GET("/setup", setupHandler.GetSetupPage)
	routes.GET("/setup/", setupHandler.GetSetupPage)
	routes.POST("/setup", setupHandler.PostSetupSubmit)
	routes.POST("/setup/", setupHandler.PostSetupSubmit)

	// 2. 首页渲染逻辑 (注入站点配置与 SEO 元数据)
	renderIndex := func(c *httpx.Context) {
		cfg := cfgMgr.Get()
		if len(indexHTML) == 0 {
			c.String(http.StatusOK, "FileCodeBox-Go is running, but web/dist/index.html is not embedded.")
			return
		}

		rendered := strings.ReplaceAll(string(indexHTML), "{{title}}", html.EscapeString(cfg.Name))
		rendered = strings.ReplaceAll(rendered, "{{description}}", html.EscapeString(cfg.Description))
		rendered = strings.ReplaceAll(rendered, "{{keywords}}", html.EscapeString(cfg.Keywords))
		// Relative Vite assets need their base before the browser encounters
		// any resource. JSON encoding escapes HTML metacharacters in values.
		runtime, _ := json.Marshal(map[string]string{"base_path": basePath, "site_url": cfg.SiteURL})
		head := `<head><base href="` + html.EscapeString(basePath) + `"><script>window.__FILECODEBOX__=` + string(runtime) + `;</script>`
		rendered = strings.Replace(rendered, "<head>", head, 1)
		c.Header("Cache-Control", "no-cache")
		sendStatic(c, "text/html; charset=utf-8", []byte(rendered))
	}

	routes.GET("/", renderIndex)
	routes.HEAD("/", renderIndex)

	// 3. SPA 与静态文件回退处理器 (NoRoute)
	engine.NoRoute(func(c *httpx.Context) {
		if !strings.HasPrefix(c.Request.URL.Path, basePath) {
			c.JSON(http.StatusNotFound, response.Error(404, "资源不存在"))
			return
		}
		rawPath := strings.TrimPrefix(c.Request.URL.Path, basePath)
		if rawPath == "" {
			renderIndex(c)
			return
		}

		// 尝试从嵌入文件系统中直接读取静态文件
		if distFS != nil && (c.Request.Method == "GET" || c.Request.Method == "HEAD") {
			f, err := distFS.Open(rawPath)
			if err == nil {
				defer f.Close()
				stat, err := f.Stat()
				if err == nil && !stat.IsDir() {
					ctype := mime.TypeByExtension(filepath.Ext(rawPath))
					if ctype == "" {
						ctype = "application/octet-stream"
					}
					if strings.HasPrefix(rawPath, "assets/") {
						c.Header("Cache-Control", "public, max-age=31536000, immutable")
					} else {
						c.Header("Cache-Control", "public, max-age=300")
					}
					etag := buildStaticETag(rawPath, stat)
					c.Header("ETag", etag)
					if ifNoneMatchMatches(c.GetHeader("If-None-Match"), etag) {
						c.Status(http.StatusNotModified)
						return
					}
					c.Header("Content-Type", ctype)
					c.Header("Content-Length", strconv.FormatInt(stat.Size(), 10))
					if c.Request.Method == http.MethodHead {
						c.Status(http.StatusOK)
						return
					}
					c.Status(http.StatusOK)
					bufPtr := staticStreamPool.Get().(*[]byte)
					_, _ = io.CopyBuffer(c.Writer, f, *bufPtr)
					staticStreamPool.Put(bufPtr)
					return
				}
			}
		}

		// 若为 GET/HEAD 且请求接受 HTML，回退到前端 SPA index.html
		accept := c.GetHeader("Accept")
		first, _, _ := strings.Cut(rawPath, "/")
		reserved := false
		switch first {
		case "api", "share", "chunk", "presign", "admin", "setup", "health", "ping", "assets":
			reserved = true
		}
		if (c.Request.Method == "GET" || c.Request.Method == "HEAD") &&
			!reserved && filepath.Ext(rawPath) == "" && (strings.Contains(accept, "text/html") || strings.Contains(accept, "*/*")) {
			renderIndex(c)
			return
		}

		// API 请求返回 404 JSON
		c.JSON(http.StatusNotFound, response.Error(404, "资源不存在"))
	})
}

func sendStatic(c *httpx.Context, contentType string, content []byte) {
	c.Header("Content-Type", contentType)
	c.Header("Content-Length", strconv.Itoa(len(content)))
	if c.Request.Method == http.MethodHead {
		c.Status(http.StatusOK)
		return
	}
	c.Data(http.StatusOK, contentType, content)
}
