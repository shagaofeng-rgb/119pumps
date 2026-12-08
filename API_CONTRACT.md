# 后台 API 契约

- 鉴权根路径为 `/api/v1/auth`。凭据登录使用账号或邮箱加口令。当前会话通过数据库校验，二次验证按成员角色在服务端要求。
- 台账、采集和管理接口以 `/api/v1` 为版本边界。现有公开询盘继续使用 `POST /api/inquiries` 并共享数据库。
- 受保护的读写根据已认证成员关系取得站点作用域。请求中的站点标识用来选择成员已获授权的站点。销售权限仅包含分配给该账号的记录。
- 需登录的操作和响应禁止缓存。跨源写入被拒绝。失败响应使用公开错误码和请求编号，数据源异常不会用模拟数据替代。
- 报表日期使用站点时区自然日，时间范围为开始日（含）到结束日后一日（不含）。接口内部时间统一 UTC。列表按稳定排序服务端分页。
- 首方统计、Google Search Console 和 GA4 各自标注来源和数据日期。只有服务端确认落库的询盘计入成功提交。

| 入口 | 方法 | 授权和行为 |
| --- | --- | --- |
| `/api/v1/auth/sign-in/email`、`/sign-in/username` | POST | 登录尝试受账户和来源限速 |
| `/api/v1/me`、`/api/v1/sites` | GET | 验证会话和站点归属 |
| `/api/v1/sites` | PATCH | 修改站点名称、报表时区，审计 |
| `/api/v1/collect/events` | POST | 访客同意、同源、小批量白名单事件，幂等入库 |
| `/api/v1/analytics/[report]` | GET | overview、live、audience、channels、pages、conversions |
| `/api/v1/leads` | GET | `q`、`status`、`page`、`size`，授权时支持 `format=csv` |
| `/api/v1/leads/[reference]` | GET、PATCH | 可见询盘、并发冲突检查、分配和跟进 |
| `/api/v1/content/[kind]` | GET、POST | 依内容类型和写权限管理草稿、发布、排期和版本 |
| `/api/v1/media` | POST | 受控图片上传、校验和重编码 |
| `/api/v1/google/[provider]` | GET、POST | GA4、GSC 的缓存读与授权同步，支持 URL 巡检 |

收集请求包含会话 ID、访客 ID 和最多 16 条事件。每条包含 UUID、页面访问 UUID、浏览路径、事件类型和时间戳。只接收白名单的目标路径、位置和时长。匹配的 `site` 和事件 ID 重复时，原记录保留。
