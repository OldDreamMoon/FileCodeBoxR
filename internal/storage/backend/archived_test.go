package backend_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"filecodebox/internal/config"
	"filecodebox/internal/model"
	"filecodebox/internal/repository"
	"filecodebox/internal/service"
	"filecodebox/internal/storage"
	"filecodebox/internal/storage/backend"
)

func requireArchivedStorageError(t *testing.T, err error) {
	t.Helper()
	if err == nil || !strings.Contains(err.Error(), "OpenDAL") || !strings.Contains(err.Error(), "归档") {
		t.Fatalf("expected an explicit archived-storage error, got %v", err)
	}
}

func TestArchivedOpenDALRejectsCurrentConfig(t *testing.T) {
	for _, kind := range []string{"opendal", " OpenDAL "} {
		t.Run(kind, func(t *testing.T) {
			cfg := config.DefaultDynamicConfig()
			cfg.FileStorage = kind
			driver, err := backend.NewDriver(cfg, config.DefaultStaticConfig())
			requireArchivedStorageError(t, err)
			if driver != nil {
				t.Fatal("archived storage returned a usable driver")
			}
		})
	}
}

func TestArchivedOpenDALPreservesHistoryAndLocalFiles(t *testing.T) {
	root := t.TempDir()
	static := config.DefaultStaticConfig()
	static.Storage.Local.RootPath = filepath.Join(root, "uploads")
	static.Storage.Local.TempPath = filepath.Join(root, "temp")
	static.Storage.Local.DataRoot = root
	db, err := repository.InitDB(filepath.Join(root, "database.db"))
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })
	cfg := config.NewConfigManager(nil)
	manager, err := backend.NewManager(db, cfg, static, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = manager.Close() })
	settings := func() string {
		t.Helper()
		var value string
		if err := db.Raw("SELECT value FROM key_values WHERE key = ?", "settings").Scan(&value).Error; err != nil {
			t.Fatal(err)
		}
		return value
	}
	before, currentID := settings(), cfg.Get().StorageID
	err = service.UpdateAdminConfig(db, cfg, map[string]interface{}{
		"file_storage": "opendal", "opendal_scheme": "fs", "storage_path": "changed",
	})
	requireArchivedStorageError(t, err)
	if settings() != before || cfg.Get().FileStorage != "local" || cfg.Get().StorageID != currentID || cfg.Get().StoragePath != "" {
		t.Fatal("rejected backend update changed persisted or active configuration")
	}

	legacy := model.StorageBackend{ID: "archived-opendal", Kind: "opendal",
		Config: `{"kind":"opendal","settings":{"opendal_scheme":"fs","opendal_fs_root":"/legacy"},"library_path":"/legacy/libopendal_c.so"}`}
	if err := db.Create(&legacy).Error; err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if err := manager.SaveFile(ctx, strings.NewReader("local data"), "same-name.txt", "text/plain"); err != nil {
		t.Fatal(err)
	}
	file := storage.StoredFile{StorageID: legacy.ID, UUIDFileName: "same-name.txt"}
	download, err := manager.GetFileResponse(ctx, file)
	requireArchivedStorageError(t, err)
	if download != nil {
		_ = download.Close()
		t.Fatal("historical OpenDAL file fell back to local storage")
	}
	requireArchivedStorageError(t, manager.DeleteFile(ctx, file))
	content, err := os.ReadFile(filepath.Join(static.Storage.Local.RootPath, "same-name.txt"))
	if err != nil || string(content) != "local data" {
		t.Fatalf("historical operation modified an unrelated local file: %q, %v", content, err)
	}
	var preserved model.StorageBackend
	if err := db.Where("id = ?", legacy.ID).Take(&preserved).Error; err != nil || preserved.Config != legacy.Config {
		t.Fatalf("historical snapshot was changed: %v", err)
	}
}
