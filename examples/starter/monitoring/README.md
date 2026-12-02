# 监控与告警

本目录包含 Prometheus 抓取配置、告警规则和 Grafana 资源：

- `prometheus.yml`：抓取 `app:3011/metrics`，加载 `alerts.yml`，并声明 Alertmanager 地址。
- `alerts.yml`：starter 关键告警规则。
- `grafana/`：面板 provisioning 与 dashboard。

## 启用告警

1. 确认 `prometheus.yml` 已加载规则文件（`rule_files: - alerts.yml`）。
2. 校验配置与规则（需本机安装 `promtool`）：

   ```bash
   promtool check config monitoring/prometheus.yml
   promtool check rules monitoring/alerts.yml
   ```

3. 将 `monitoring/` 挂载到 Prometheus 容器（例如 `-v ./monitoring:/etc/prometheus`），
   重载配置：`curl -X POST http://localhost:9090/-/reload`（需 `--web.enable-lifecycle`）
   或给 Prometheus 进程发 `SIGHUP`。
4. 在 `http://localhost:9090/alerts` 查看规则状态；规则无依赖指标时会显示 inactive，不会误报。

## Alertmanager（人工/环境项）

`prometheus.yml` 中 `alertmanager:9093` 只是地址占位，**Alertmanager 不在本项目 compose 中，需单独部署**：

```bash
docker run -d --name alertmanager -p 9093:9093 \
  -v "$PWD/monitoring/alertmanager.yml:/etc/alertmanager/alertmanager.yml" \
  prom/alertmanager
```

最小 `monitoring/alertmanager.yml` 示例（按实际渠道替换 webhook）：

```yaml
route:
  receiver: default
receivers:
  - name: default
    webhook_configs:
      - url: 'https://example.com/alert-webhook'
```

未部署 Alertmanager 时告警规则仍会评估，只是无法推送通知；请按环境修改 target 与接收渠道。

## 指标来源与说明

- 业务指标来自 `GET /metrics`（`server/routes/gateway-ext.js`）：`gateway_endpoint_errors`、
  `gateway_endpoint_requests`、`gateway_endpoint_max_ms`、`gateway_endpoint_avg_ms`、
  `gateway_slow_requests`、`process_mem_rss_bytes` 等。
- `gateway_*` 是滚动窗口 **gauge 快照**，不是严格递增 counter：
  - 错误率 = HTTP>=400 错误数 / 请求数（含 4xx/5xx），并非纯 5xx；
  - 项目未暴露直方图，P95 规则用 `max/avg` 近似；
  - 登录失败用登录接口的 `gateway_endpoint_errors`（401/429）近似。
- `node_*`（磁盘/内存）来自 **node_exporter**，需单独部署并在 `prometheus.yml`
  启用注释中的 `node_exporter` 抓取任务，否则相关规则不会触发。
- 备份时效告警暂未启用：项目 `/metrics` 未暴露备份成功时间指标。需在
  `gateway-ext.js` 暴露 `starter_last_backup_success_timestamp_seconds`（Unix 秒）后，
  取消 `alerts.yml` 中 `BackupOverdue` 规则的注释。
