# -*- coding: utf-8 -*-
"""security_watch の確認漏れ防止のテスト: python -m unittest discover -s security"""
import contextlib
import io
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import security_watch as sw


def record(cid, vendor="acme", product="x", desc=""):
    return {"cveMetadata": {"cveId": cid, "state": "PUBLISHED", "dateUpdated": "2026-12-01T00:00:00"},
            "containers": {"cna": {"affected": [{"vendor": vendor, "product": product}],
                                   "descriptions": [{"lang": "en", "value": desc}],
                                   "metrics": [{"cvssV3_1": {"baseScore": 9.8}}]}}}


class WatchTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state_path = os.path.join(tmp.name, "state.json")
        self.last_run = datetime.now(timezone.utc) - timedelta(days=1)
        self.save({"lastRun": self.last_run.isoformat(), "known": {}})
        self.records, self.delta, self.fail, self.issues = {}, [], set(), []
        self.add([], self.last_run - timedelta(days=5))
        for p in (mock.patch.object(sw, "STATE", self.state_path),
                  mock.patch.object(sw, "LOG_DIR", os.path.join(tmp.name, "log")),
                  mock.patch.object(sw, "http_json", self.http),
                  mock.patch.object(sw, "gh_issue", self.issue),
                  mock.patch.object(sw, "send_mail", lambda *a: False)):
            p.start()
            self.addCleanup(p.stop)

    def save(self, state):
        with open(self.state_path, "w", encoding="utf-8") as fh:
            json.dump(state, fh)

    def state(self):
        with open(self.state_path, encoding="utf-8") as fh:
            return json.load(fh)

    def add(self, recs, when):
        for r in recs:
            self.records[r["cveMetadata"]["cveId"]] = r
        self.delta.append({"fetchTime": when.isoformat(), "updated": [
            {"cveId": r["cveMetadata"]["cveId"], "githubLink": r["cveMetadata"]["cveId"]} for r in recs]})

    def http(self, url, data=None, **kw):
        key = "osv" if url == sw.OSV_QUERY_URL else url
        if key in self.fail:
            raise RuntimeError("down")
        if key == "osv":
            return {}
        return self.delta if url == sw.DELTA_LOG_URL else self.records[url]

    def issue(self, repo, token, title, body, labels):
        self.issues.append(body)
        return "https://example.invalid/1"

    def run_watch(self):
        with mock.patch("sys.argv", ["x"]), contextlib.redirect_stdout(io.StringIO()):
            return sw.main()

    def test_reads_more_than_6000(self):
        # 旧版は CVE 番号の古い側を切り捨てていた
        recs = [record("CVE-2020-0001", "PostgreSQL", "PostgreSQL")]
        recs += [record(f"CVE-2026-{i}") for i in range(10000, 16500)]
        self.add(recs, datetime.now(timezone.utc))
        self.assertEqual(self.run_watch(), 0)
        self.assertIn("[要対応] CVE-2020-0001", self.issues[0])

    def test_failed_fetch_is_retried_next_run(self):
        self.add([record("CVE-2026-1", "PostgreSQL", "PostgreSQL")], datetime.now(timezone.utc))
        self.fail = {"CVE-2026-1"}
        self.run_watch()
        self.assertEqual(self.issues, [])
        self.assertEqual(self.state()["pending"]["CVE-2026-1"]["tries"], 1)
        self.delta, self.fail = self.delta[:1], set()
        self.run_watch()
        self.assertIn("CVE-2026-1", self.issues[0])
        self.assertEqual(self.state()["pending"], {})

    def test_time_budget_leaves_rest_pending(self):
        targets = {"CVE-2026-1": {"url": "CVE-2026-1", "tries": 0}}
        fetched, pending, gave_up = sw.fetch_records(targets, budget=-1)
        self.assertEqual((fetched, pending, gave_up), ({}, targets, []))

    def test_late_published_delta_is_caught_and_not_repeated(self):
        self.add([record("CVE-2026-1", "PostgreSQL", "PostgreSQL")], self.last_run - timedelta(minutes=5))
        self.run_watch()
        self.run_watch()
        self.assertEqual(len(self.issues), 1)

    def test_strong_match_wins_over_earlier_weak_match(self):
        self.add([record("CVE-2026-1", "PostgreSQL", "PostgreSQL", "affects Supabase")], datetime.now(timezone.utc))
        self.run_watch()
        self.assertIn("[要対応] CVE-2026-1 — PostgreSQL", self.issues[0])

    def test_postgresql_official_record_without_vendor(self):
        rec = record("CVE-2026-1", "n/a", "PostgreSQL")
        rec["containers"]["adp"] = [{"affected": [{"vendor": "Red Hat", "product": "rhel"}]}]
        self.add([rec, record("CVE-2026-2", "Other", "PostgreSQL")], datetime.now(timezone.utc))
        self.run_watch()
        self.assertIn("[要対応] CVE-2026-1 — PostgreSQL", self.issues[0])
        self.assertNotIn("CVE-2026-2", self.issues[0])

    def test_state_not_advanced_when_source_or_notification_fails(self):
        before = self.state()
        self.fail = {sw.DELTA_LOG_URL}
        with self.assertRaises(RuntimeError):
            self.run_watch()
        self.fail = set()
        self.add([record("CVE-2026-1", "PostgreSQL", "PostgreSQL")], datetime.now(timezone.utc))
        with mock.patch.object(sw, "gh_issue", side_effect=RuntimeError("down")):
            self.assertEqual(self.run_watch(), 1)
        self.assertEqual(self.state(), before)

    def test_osv_failure_keeps_its_own_start_point(self):
        self.fail = {"osv"}
        self.run_watch()
        self.assertEqual(self.state()["osvSince"]["firebase-tools"], self.last_run.isoformat())
        self.fail = set()
        self.run_watch()
        self.assertEqual(self.state()["osvSince"], {})


if __name__ == "__main__":
    unittest.main()
