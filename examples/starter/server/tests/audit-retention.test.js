import { describe, it, expect, vi } from 'vitest';
import { createAuditRetentionService, cutoffOf } from '../services/audit-retention.js';

function makeArchive() {
  return {
    calls: [],
    async archive(opts) {
      this.calls.push(opts);
      return { dryRun: opts.dryRun, purge: opts.purge, count: 3, purged: opts.purge ? 3 : 0, table: opts.table, file: opts.purge ? 'audit-x.json.gz' : null };
    },
  };
}

describe('audit-retention', () => {
  it('默认保留 180 天，截止时间为 now - 180 天', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    const cut = cutoffOf(180, now);
    expect(cut).toBe('2026-06-06 12:00:00');
  });

  it('runOnce 调用 archive 时 purge=true（先归档后删除由 archive 保证）', async () => {
    const archive = makeArchive();
    const svc = createAuditRetentionService({ auditArchiveService: archive, retentionDays: 180, logger: { info() {}, error() {} } });
    const r = await svc.runOnce();
    expect(archive.calls).toHaveLength(1);
    expect(archive.calls[0]).toMatchObject({ dryRun: false, purge: true, table: 'audit_snapshots' });
    expect(archive.calls[0].beforeDate).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(r.retentionDays).toBe(180);
    expect(svc.status().lastRun.purged).toBe(3);
  });

  it('dryRun=true 时不 purge', async () => {
    const archive = makeArchive();
    const svc = createAuditRetentionService({ auditArchiveService: archive, logger: { info() {}, error() {} } });
    await svc.runOnce({ dryRun: true });
    expect(archive.calls[0]).toMatchObject({ dryRun: true, purge: false });
  });

  it('start/stop 管理定时器，disabled 时不启动', () => {
    const archive = makeArchive();
    const svc = createAuditRetentionService({ auditArchiveService: archive, intervalMs: 3600000, logger: { info() {}, error() {} } });
    expect(svc.start()).toBe(true);
    expect(svc.status().scheduled).toBe(true);
    expect(svc.stop()).toBe(true);
    expect(svc.status().scheduled).toBe(false);
    const disabled = createAuditRetentionService({ auditArchiveService: archive, enabled: false, logger: { info() {}, error() {} } });
    expect(disabled.start()).toBe(false);
  });

  it('archive 失败时记录 lastRun.error 并抛出', async () => {
    const archive = { archive: vi.fn().mockRejectedValue(new Error('disk full')) };
    const svc = createAuditRetentionService({ auditArchiveService: archive, logger: { info() {}, error() {} } });
    await expect(svc.runOnce()).rejects.toThrow('disk full');
    expect(svc.status().lastRun.error).toBe('disk full');
  });
});
