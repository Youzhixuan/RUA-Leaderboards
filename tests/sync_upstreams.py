"""Real local Git remotes, bundles and isolated builds. Never issue network requests here."""

import io
import json
import os
import runpy
import shutil
import subprocess
import tempfile
import unittest
from contextlib import chdir, redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SYNC = runpy.run_path(str(ROOT / "scripts" / "sync-upstreams.py"))
sync, git = SYNC["sync"], SYNC["git"]


def write(file, text):
    path = Path(file)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf8")


def commit():
    git("add", "-A")
    git("commit", "-qm", "Fixture")


def add_agent(key, score="1"):
    listing = Path("data/libero/agents.json")
    rows = json.loads(listing.read_text()) if listing.exists() else []
    rows.append({"id": key, "name": key, "interface": "json", "links": {}})
    write(listing, json.dumps(rows))
    write(f"data/libero/results/{key}.csv", f"sample,success\nspatial-00-00,{score}\n")


def snapshot(keys, code="", generation="2026-01-01"):
    board = {"id": "libero", "samples": 1, "models": keys}
    index = {"generated": generation, "benches": [board], "models": []}
    data = {"../summary/index.json": index, "../summary/libero/bench.json": {"name": "LIBERO"}}
    for key in keys:
        run = f"{key}/sample"
        index["models"].append({"id": key, "run": run, "bench": "libero", "links": []})
        data[f"../summary/libero/{key}/results.json"] = {
            "model": key, "run": run, "success": "1", "fidelity": "E", "turns": [8]}
    write("vendor/homepage/assets/leaderboard-data-12345678.js",
          f"const summary=Object.assign({json.dumps(data)});")
    write("vendor/homepage/assets/index-12345678.js", code)
    git("add", "vendor/homepage")
    tree = git("write-tree", "--prefix=vendor/homepage/")
    sha = git("commit-tree", tree, "-m", "Generated site")
    git("update-ref", "refs/heads/homepage", sha)
    if Path("vendor/homepage.sha").exists():
        git("restore", "--staged", "vendor/homepage")
    return sha


class Sync(unittest.TestCase):
    def setUp(self):
        # Keep simulated review warnings out of the real Actions annotations.
        self.enterContext(redirect_stdout(io.StringIO()))
        folder = tempfile.TemporaryDirectory(dir=ROOT, prefix=".sync-test-")
        self.addCleanup(folder.cleanup)
        identity = {
            "GIT_AUTHOR_NAME": "Test", "GIT_COMMITTER_NAME": "Test",
            "GIT_AUTHOR_EMAIL": "test@example.org", "GIT_COMMITTER_EMAIL": "test@example.org",
            "GIT_TERMINAL_PROMPT": "0",
        }
        for key, value in identity.items():
            if key in os.environ:
                self.addCleanup(os.environ.__setitem__, key, os.environ[key])
            else:
                self.addCleanup(os.environ.pop, key)
            os.environ[key] = value
        self.root = Path(folder.name)
        self.up = self.root / "up"
        self.up.mkdir()
        with chdir(self.up):
            git("init", "-q", "-b", "main")
            write(".gitignore", "dist/\n.sync-*/\n")
            write("README.md", "base\n<!-- scores:start (generated) -->\nold\n<!-- scores:end -->\n")
            write("data/libero/tasks.csv", "task,samples\nspatial-00,1\n")
            add_agent("old")
            sha = snapshot(["old"])
            write("vendor/homepage.sha", sha)
            commit()
        git("clone", "-q", self.up, self.root / "fork")
        self.enterContext(chdir(self.root / "fork"))
        Path("scripts").mkdir()
        shutil.copy(ROOT / "scripts/sync-upstreams.mjs", "scripts")
        write("custom.txt", "local content")
        write("package.json", json.dumps({"scripts": {
            "test": "node -e \"require('fs').accessSync('custom.txt')\"",
            "build": "node -e \"require('fs').mkdirSync('dist')\"",
        }}))
        commit()
        self.start = git("rev-parse", "HEAD")

    def unchanged(self):
        self.assertEqual(git("rev-parse", "HEAD"), self.start)
        self.assertEqual(git("status", "--porcelain"), "")
        self.assertFalse(Path("vendor/rua-data.json").exists())

    def test_new_agent_and_repeated_sync(self):
        with chdir(self.up):
            add_agent("new")
            write("README.md", "base\n<!-- scores:start (generated) -->\nnew\n<!-- scores:end -->\n")
            commit()
            main = git("rev-parse", "HEAD")
            sha = snapshot(["old", "new"])
        sync("rua", remote=self.up)
        self.assertEqual(git("merge-base", main, "HEAD"), main)
        self.assertEqual(Path("custom.txt").read_text(), "local content")
        self.assertIn("new", Path("README.md").read_text())
        overlay = json.loads(Path("vendor/rua-data.json").read_text())
        self.assertEqual(overlay["sha"], sha)
        self.assertEqual(overlay["data"]["../summary/libero/new/results.json"]["turns"], [8])
        old = git("rev-parse", "HEAD")
        sync("rua", remote=self.up)
        self.assertEqual(git("rev-parse", "HEAD"), old)
        with chdir(self.up):
            snapshot(["old", "new"], generation="2026-01-02")
        sync("rua", remote=self.up)
        self.assertEqual(git("rev-parse", "HEAD"), old)

    def test_merge_conflict_preserves_fork(self):
        write("README.md", "local version\n")
        commit()
        self.start = git("rev-parse", "HEAD")
        with chdir(self.up):
            write("README.md", "upstream version\n")
            commit()
        with self.assertRaises(subprocess.CalledProcessError) as caught:
            sync("rua", remote=self.up)
        self.assertIn(b"CONFLICT", caught.exception.output)
        self.unchanged()

    def test_code_requires_review(self):
        with chdir(self.up):
            write(".github/workflows/run.yml", "example")
            commit()
        with self.assertRaisesRegex(ValueError, "unsafe change"):
            sync("rua", remote=self.up)
        self.unchanged()

    def test_offline(self):
        with self.assertRaises(subprocess.CalledProcessError):
            sync("rua", remote=self.root / "offline")
        self.unchanged()

    def test_invalid_sample(self):
        with chdir(self.up):
            add_agent("new", score="2")
            commit()
        with self.assertRaisesRegex(ValueError, "bad sample"):
            sync("rua", remote=self.up)
        self.unchanged()

    def test_disjoint_ci_bundles(self):
        with chdir(self.up):
            add_agent("new")
            commit()
            snapshot(["old", "new"], code="throw Error('must never execute')")
        out = self.root / "bundles"
        out.mkdir()
        sync("rua", out, remote=self.up)
        self.unchanged()
        for kind, ref in [("homepage", "refs/heads/homepage-review"), ("data", "HEAD")]:
            git("-c", "fetch.fsckObjects=true", "fetch", "--no-tags", out / f"{kind}.bundle", ref)
            SYNC["allowed"]("HEAD", "FETCH_HEAD", kind)
            with self.assertRaises(ValueError):
                SYNC["allowed"]("HEAD", "FETCH_HEAD", "data" if kind == "homepage" else "homepage")


class CurrentData(unittest.TestCase):
    def test_literal_extraction_rejects_dynamic_code(self):
        fixture = b'const d = Object.assign({"../summary/index.json": {benches: [process.exit(42)]}})'
        result = subprocess.run(["node", "scripts/sync-upstreams.mjs"], input=fixture, capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertIn(b"Unsupported RUA data expression", result.stderr)

    def test_real_boards(self):
        for board in SYNC["BOARDS"]:
            SYNC["validate_board"]("HEAD", board)
        chunk = next(Path("vendor/homepage/assets").glob("leaderboard-data-*.js"))
        parsed = json.loads(subprocess.check_output(["node", "scripts/sync-upstreams.mjs"],
                                                    input=chunk.read_bytes()))
        SYNC["validate_homepage"](parsed["previous"], parsed["incoming"])
        parsed["incoming"]["../summary/index.json"]["benches"].append({"id": "libero-pro"})
        with self.assertRaisesRegex(ValueError, "native LIBERO-PRO"):
            SYNC["validate_homepage"](parsed["previous"], parsed["incoming"])
