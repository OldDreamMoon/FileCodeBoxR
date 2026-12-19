package config

import (
	"encoding/json"
	"strings"
)

// 仅原样保留已归档 OpenDAL 的旧字段，避免迁移或修改其他配置时丢失恢复所需的数据。
// 这些字段不激活驱动；后端工厂始终拒绝当前配置和历史快照中的 opendal 类型。
func (c *DynamicConfig) UnmarshalJSON(data []byte) error {
	type plain DynamicConfig
	if err := json.Unmarshal(data, (*plain)(c)); err != nil {
		return err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	for key, value := range fields {
		if strings.HasPrefix(key, "opendal_") {
			if c.LegacyStorageOptions == nil {
				c.LegacyStorageOptions = make(map[string]json.RawMessage)
			}
			if string(value) == "null" {
				delete(c.LegacyStorageOptions, key)
			} else {
				c.LegacyStorageOptions[key] = append(json.RawMessage(nil), value...)
			}
		}
	}
	return nil
}

func (c DynamicConfig) MarshalJSON() ([]byte, error) {
	type plain DynamicConfig
	data, err := json.Marshal(plain(c))
	if err != nil {
		return nil, err
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return nil, err
	}
	for key, value := range c.LegacyStorageOptions {
		if strings.HasPrefix(key, "opendal_") {
			fields[key] = value
		}
	}
	return json.Marshal(fields)
}
