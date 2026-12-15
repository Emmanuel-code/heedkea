import { test } from "node:test";
import assert from "node:assert/strict";
import { backupStaleness, BACKUP_STALE_DAYS } from "../backup.ts";
import { parseCrashLog, appendCrashLog, formatCrashLog, CRASH_LOG_MAX } from "../crashLog.ts";
import { scanConfidenceAdvice } from "../imagePrep.ts";

const NOW = 1_800_000_000_000;
test("backup staleness: never, fresh, stale", () => {
  assert.equal(backupStaleness(null, NOW).stale, true);
  assert.equal(backupStaleness(NOW, NOW).stale, false);
  assert.equal(backupStaleness(NOW - BACKUP_STALE_DAYS * 86400000, NOW).stale, true);
});
test("crash log parse/append/prune/format", () => {
  assert.deepEqual(parseCrashLog("junk"), []);
  let log = parseCrashLog(null);
  for (let i = 0; i < CRASH_LOG_MAX + 5; i++) log = appendCrashLog(log, { at: NOW + i, message: `e${i}` });
  assert.equal(log.length, CRASH_LOG_MAX);
  assert.match(formatCrashLog(log), /crash log/);
  assert.match(formatCrashLog([]), /no crashes/);
});
test("scan confidence advice", () => {
  assert.equal(scanConfidenceAdvice("high").retakeRecommended, false);
  assert.equal(scanConfidenceAdvice("medium").retakeRecommended, true);
  assert.equal(scanConfidenceAdvice(undefined).level, "low");
});
