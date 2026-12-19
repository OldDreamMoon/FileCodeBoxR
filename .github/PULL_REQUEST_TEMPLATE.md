## 变更摘要

简要说明本次 PR 的目的、影响范围和主要改动。

## 变更类型

- [ ] Bug 修复
- [ ] 新功能
- [ ] 重构 / 性能优化
- [ ] 构建 / CI/CD / 文档

## 自检清单

- [ ] 已运行相关静态检查与测试（前端 `pnpm build` / `node --test`；后端 `build_go.py vet` / `go test`）
- [ ] 若升级了 `gorm` 或调整了构建依赖，已核对 `build/patches/gorm-hooks.json` 与 `inspect_server` 检查
- [ ] 未提交真实密钥、数据库、测试产物或私有主机信息
- [ ] 若涉及用户可见文案或配置项，已同步更新中英文语言包与 `README.md` / 示例配置
