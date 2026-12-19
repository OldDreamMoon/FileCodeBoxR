package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"filecodebox/internal/api/handler/common"
	"filecodebox/internal/api/middleware"
	"filecodebox/internal/api/router"
	"filecodebox/internal/config"
	"filecodebox/internal/model"
	"filecodebox/internal/repository"
	"filecodebox/internal/storage"
	"filecodebox/internal/storage/backend"
	"filecodebox/internal/task"

	"filecodebox/internal/api/httpx"
)

func main() {
	var (
		configPath  string
		showVersion bool
		cleanNow    bool
	)
	flag.StringVar(&configPath, "c", "configs/config.yaml", "path to configuration file")
	flag.BoolVar(&showVersion, "v", false, "show version")
	flag.BoolVar(&cleanNow, "clean-now", false, "execute all cleanup tasks immediately and exit")
	flag.Parse()

	if showVersion {
		fmt.Printf("FileCodeBox-Go (FileCodeBoxR) %s\n", common.AppVersion)
		return
	}

	log.Printf("[INFO] 正在启动 FileCodeBox-Go %s ...", common.AppVersion)

	// 1. 加载静态启动配置
	staticCfg, err := config.LoadStaticConfig(configPath)
	if err != nil {
		log.Fatalf("[FATAL] 加载配置文件失败: %v", err)
	}

	// 2. 初始化数据库连接并自动迁移数据表
	db, err := repository.InitDB(staticCfg.Database.DSN)
	if err != nil {
		log.Fatalf("[FATAL] 数据库初始化失败: %v", err)
	}
	log.Printf("[INFO] 数据库初始化与自动迁移完成 (DSN: %s)", staticCfg.Database.DSN)

	// 3. 加载并同步动态配置
	dynCfg, err := repository.LoadDynamicConfig(db)
	if err != nil {
		log.Fatalf("[FATAL] 加载动态系统配置失败: %v", err)
	}

	// 确保 JWTSecret 已初始化
	if err := repository.EnsureJWTSecret(db, dynCfg, staticCfg.Security.JWTSecret); err != nil {
		log.Fatalf("[FATAL] 初始化签名密钥失败: %v", err)
	}

	configMgr := config.NewConfigManager(dynCfg)
	activeDynCfg := configMgr.Get()
	log.Printf("[INFO] 动态业务配置已装载 (站点名称: %s, 存储引擎: %s)", activeDynCfg.Name, activeDynCfg.FileStorage)

	// 4. 初始化文件存储驱动
	storageDriver, err := backend.NewManager(db, configMgr, staticCfg, nil)
	if err != nil {
		log.Fatalf("[FATAL] 存储驱动初始化失败: %v", err)
	}
	defer storageDriver.Close()

	// 若指定了 --clean-now，则执行全量清理任务后退出
	if cleanNow {
		log.Println("[INFO] 正在以单次执行模式运行垃圾回收与清理任务...")
		cleanCtx := context.Background()
		task.CleanExpiredFiles(cleanCtx, db, configMgr, storageDriver, staticCfg.Storage.Local.RootPath)
		task.CleanExpiredPresignSessions(cleanCtx, db, configMgr, storageDriver)
		task.CleanIncompleteUploads(cleanCtx, db, configMgr, storageDriver)
		log.Println("[INFO] 单次垃圾回收与清理任务执行完毕")
		return
	}

	// 确保本地 NAS 目录存在
	_ = os.MkdirAll(staticCfg.GetLocalRoot(), 0755)

	// 5. 设置 HTTP 服务与路由
	r := httpx.New()
	r.Use(middleware.AccessLogger(httpx.DefaultWriter), middleware.Recovery(httpx.DefaultErrorWriter))

	serverStartTime := time.Now()
	// 记录系统启动时间
	var sysStartKv model.KeyValue
	if err := db.Where("`key` = ?", "sys_start").First(&sysStartKv).Error; err != nil || sysStartKv.ID == 0 {
		db.Create(&model.KeyValue{
			Key:       "sys_start",
			Value:     fmt.Sprintf("%d", serverStartTime.Unix()),
			CreatedAt: serverStartTime,
		})
	}

	// 注册全局路由表
	if err := router.SetupRouter(r, db, configMgr, storageDriver, staticCfg, serverStartTime); err != nil {
		log.Fatalf("[FATAL] 路由初始化失败: %v", err)
	}

	// 启动后台定时任务调度器
	taskScheduler := task.NewScheduler(db, configMgr, storageDriver, staticCfg.Storage.Local.RootPath)
	if err := taskScheduler.Start(); err != nil {
		log.Printf("[WARN] 后台任务调度器启动异常: %v", err)
	}

	listenAddr := fmt.Sprintf("%s:%d", staticCfg.Server.Host, staticCfg.Server.Port)
	srv := &http.Server{
		Addr:              listenAddr,
		Handler:           r,
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       90 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	// 6. 优雅启动与优雅停止
	go func() {
		log.Printf("[INFO] 服务正在监听: http://%s", listenAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("[FATAL] 服务监听异常: %v", err)
		}
	}()

	// 监听系统中断信号 (SIGINT, SIGTERM)
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("[INFO] 正在关闭服务...")

	// 优雅停止后台定时调度器
	<-taskScheduler.Stop().Done()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("[FATAL] 服务强制关闭: %v", err)
	}

	log.Println("[INFO] 服务已优雅退出")
}

func createStorageDriver(cfg *config.DynamicConfig, staticCfg *config.StaticConfig) (storage.Driver, error) {
	return backend.NewDriver(cfg, staticCfg)
}
