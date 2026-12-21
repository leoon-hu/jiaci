# 公开页面复验与自愿参与的学习统计

两项功能均默认关闭。启用前应核对实际数据流、同意文案、保留时间、隐私说明和网站部署权限。首版适用于单机 Node 24 和私有持久存储。

## 对接发布复验

在受控构建流程记录部署制品的 SHA-256。按每个已运行实例分别设置 `SEO_RELEASE_ARTIFACT` 为该制品的 64 位小写十六进制摘要。首页、词典和协议页面会回传 `X-SEO-Artifact`。反向代理需要保留此响应头。无效值不会回显。请从制品库核对真实摘要，勿填写 Git 提交号。配置值由部署方提供，网站没有自行认证制品的能力。

## 接入学习统计

1. 为本机准备一个独立 0700 目录。Docker Compose 使用持久卷中的 `/app/storage/activation`，直接运行时设置 `SEO_ACTIVATION_DIR`。保存下面格式的 `plan.json`。仅允许首页、词典首页和已登记的词表或分页地址。
2. 在构建和运行环境配置本站 HTTPS 地址、`SEO_ACTIVATION_ENABLED=1` 和独立的 `SEO_ACTIVATION_HMAC_KEY`。密钥使用 32 个随机字节的十六进制编码，通过秘密管理器提供。Compose 读取 `APP_URL`，直接运行使用 `SITE_URL`。执行 `npm run activation:export -- --check` 检查计划。变更配置需重新构建。保留系统环境，单独运行命令前确认已加载所需环境变量。
3. 只有用户点击同意才设置专用的 24 小时 Cookie。用户可在同一浏览器的词典首页撤回。本机 SQLite 保存去标识会话、入口、来源和已核准的活动编号，新注册时关联去标识账号与注册时间。导出只读取必要的学习打分。无邮箱、词条、完整引荐网址或原始账号 ID。首个学习打分限学习卡片中的认识、模糊、已掌握。列表操作不算激活。

```json
{
  "version": 1, "site": "jiaci.app", "synthetic": false, "sourceId": "jiaci-v1",
  "windowHours": 24, "landingUrls": ["/", "/dict", "/dict/book/cet4"], "campaigns": []
}
```

## 文件交付与停用

```sh
npm run activation:export -- 2026-12-16T00:00:00Z 2026-12-17T00:00:00Z --out /app/storage/activation/check.json
```

手动导出默认保留未完成状态。数据和注册关联均完整且没有中断或写入告警时可加 `--complete`。有持续完整性保证的环境可每日执行 `npm run activation:export -- --daily --complete`。此操作自动选择留足 24 小时观察期的最近完整 UTC 访问日，原子更新同目录 `daily.json`。未采集、空台账、配置不符或账户无法复核时停止导出，不能推断没有访问。用受信任的文件传递方式交给引擎的 `--activation-feed`。这些统计仅覆盖同意参与的样本。

撤回会删除当前浏览器对应的本地关联，已导出的数据需要在接收端另行清理。写入时会清除超过 30 天的旧访问。停用、换密钥或改白名单时应清理旧台账及其备份、导出文件和下游数据。在维护窗口外避免改变密钥或白名单。关闭开关后重新构建，网站业务库无需迁移。
