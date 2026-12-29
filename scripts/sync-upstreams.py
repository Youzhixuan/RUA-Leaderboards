"""Stage upstream updates in a disposable clone. Only a tested fast-forward can reach HEAD."""

import argparse
import csv
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from contextlib import chdir
from pathlib import Path

RUA = "https://github.com/Littleor/RUA-Leaderboards.git"
BOARDS = ("libero", "robodojo", "robodojo-realtime", "robolab")
VLA = ("data/libero-pro/upstream/vla-leaderboard.json", "data/libero-pro/generated/leaderboard.json")
OVERLAY = Path("vendor/rua-data.json")
SITE = Path("vendor/homepage")
INDEX = "../summary/index.json"
AGENT = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
DATA = re.compile(r"data/(" + "|".join(BOARDS) + r")/(agents\.json|results/[a-z0-9-]+\.csv)")


def check(condition, message):
    if not condition:
        raise ValueError(f"Manual review required: {message}")


def git(*args, raw=False, **kwargs):
    value = subprocess.check_output(["git", *args], **kwargs)
    return value if raw else value.decode("utf8").strip()


def allowed(base, tip, kind="data"):
    """Also run from the trusted base on the writer. Never check out a proposed bundle there."""
    fields = git("diff", "--raw", "--no-renames", "-z", base, tip, raw=True).decode().split("\0")
    boards = set()
    for change, path in zip(fields[::2], fields[1::2]):
        _, mode, _, _, status = change.split()
        if kind == "homepage":
            safe = (path == "vendor/homepage.sha" or re.fullmatch(r"vendor/homepage/[\w./-]+", path))
            check(safe and mode in ("100644", "000000"), f"unexpected snapshot file {path!r}")
            continue
        match = DATA.fullmatch(path)
        if match:
            boards.add(match[1])
        generated = kind == "data" and path in (*VLA, OVERLAY.as_posix())
        check(mode == "100644" and (match or path == "README.md" or generated),
              f"unsafe change {status} {path!r}. Check workflows, code or a new/native LIBERO-PRO board.")
        check(not (path.endswith(".csv") and status != "A"), f"existing samples changed: {path}")
    return boards


def validate_board(base, board):
    root = Path("data", board)
    agents = json.loads((root / "agents.json").read_text("utf8"))
    old = json.loads(git("show", f"{base}:data/{board}/agents.json"))
    indexed = {a["id"]: a for a in agents}
    check(len(agents) == len(indexed) and agents, f"{board} duplicate or empty agents")
    for model in old:
        check(indexed.get(model["id"]) == model, f"{board}: removed or changed {model['id']}")
    with (root / "tasks.csv").open(encoding="utf8") as f:
        tasks = {r["task"]: int(r.get("samples") or (10 if board == "robolab" else 50))
                 for r in csv.DictReader(f)}
    for model in agents:
        key = model["id"]
        check(AGENT.fullmatch(key) and model["name"] and model["interface"] in ("json", "mcp", "code"),
              f"{board}: malformed agent {key}")
        check(all(url.startswith("https://") for url in model["links"].values()), f"{key}: unsafe URL")
        if "reported" in model:
            check(model in old, f"{key}: new paper protocol")
            continue
        with (root / "results" / f"{key}.csv").open(encoding="utf8") as f:
            rows = csv.reader(f)
            check(next(rows) == ["sample", "success"], f"{key}: invalid CSV header")
            samples = set()
            by_task = Counter()
            for sample, success in rows:
                task, _, number = sample.rpartition("-")
                # RoboDojo includes substitute layouts from its spare pool.
                limit = 75 if board.startswith("robodojo") else tasks.get(task, 0)
                check(re.fullmatch(r"[0-9]{2}", number) and int(number) < limit and task in tasks
                      and sample not in samples and success in ("0", "1"), f"{key}: bad sample {sample}")
                samples.add(sample)
                by_task[task] += 1
            check(by_task == tasks, f"{key}: incomplete task coverage")
    expected = {key for key, row in indexed.items() if "reported" not in row}
    check(expected == {p.stem for p in (root / "results").glob("*.csv")}, f"{board}: orphan CSV")


def merge_rua(base, sha):
    ancestor = git("merge-base", base, sha)
    if ancestor == sha or not git("diff", "--stat", ancestor, sha):
        return
    boards = allowed(ancestor, sha, "rua")
    check(not git("rev-list", "-1", f"{ancestor}..{sha}", "--", ".github/workflows"),
          "RUA workflow history changed")
    git("merge", "--no-edit", "--no-ff", "--no-commit", sha, stderr=subprocess.STDOUT)
    # A score PR usually updates the generated README tables and news. Keep fork-specific
    # instructions and links outside those sections out of the automatic merge surface.
    def fixed_readme(text):
        text = re.sub(r"(?ms)^## News\n.+?(?=^## )", "", text.replace("\r\n", "\n"))
        return re.sub(r"(?s)<!-- ([\w-]*scores):start .*?<!-- \1:end -->", "", text)
    check(fixed_readme(git("show", f"{base}:README.md")) == fixed_readme(git("show", ":README.md")),
          "README changed outside news or generated results")
    for board in boards:
        validate_board(base, board)
    git("commit", "-m", f"Merge RUA data from Littleor/RUA-Leaderboards@{sha}")


def validate_homepage(old, new):
    """Freeze protocols, sample counts, historical results and model identities."""
    index = new[INDEX]
    previous = {b["id"]: b for b in old[INDEX]["benches"]}
    current = {b["id"]: b for b in index["benches"]}
    check(len(current) == len(index["benches"]) and previous.keys() == current.keys()
          and not any(re.fullmatch(r"libero[ _-]?pro", k, re.I) for k in current),
          "changed RUA benchmarks or native LIBERO-PRO support")
    models = {(m["bench"], m["id"]): m for m in index["models"]}
    check(len(models) == len(index["models"]), "duplicate RUA models")
    expected = {INDEX}
    ids = set()
    for board, b in current.items():
        before = previous[board]
        path = f"../summary/{board}/bench.json"
        expected.add(path)
        check(old[path] == new[path] and b.keys() == before.keys() and
              all(b[k] == before[k] for k in b if k != "models"), f"{board} protocol changed")
        check(len(set(b["models"])) == len(b["models"]) and set(before["models"]) <= set(b["models"]),
              f"{board} missing or duplicate models")
        for key in b["models"]:
            ids.add((board, key))
            m = models[board, key]
            check(AGENT.fullmatch(key) and all(link["url"].startswith("https://") for link in m["links"])
                  and m.get("submission", "https://").startswith("https://"), f"invalid metadata: {key}")
            if "reported" in m:
                check(m in old[INDEX]["models"], f"changed reported protocol: {key}")
                continue
            path = f"../summary/{board}/{key}/results.json"
            expected.add(path)
            row, n = new[path], b["samples"]
            check(row["model"] == key and row["run"] == m["run"] and
                  re.fullmatch(r"[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+", row["run"]), f"{path} invalid run")
            check(len(row["success"]) == n and re.fullmatch("[01-]+", row["success"])
                  and len(row["fidelity"]) == n and re.fullmatch("[EAPM-]+", row["fidelity"]),
                  f"{path} invalid outcomes")
            for k in ("steps", "turns", "tokens", "score", "init_state"):
                if row.get(k) is not None:
                    check(len(row[k]) == n, f"{path} wrong length for {k}")
            if path in old:
                check(row["success"] == old[path]["success"], f"{path} existing outcomes changed")
                check(row["run"] == old[path]["run"] and
                      row["fidelity"].count("-") <= old[path]["fidelity"].count("-"),
                      f"{path} run changed or replays lost")
            else:
                csv_path = Path("data", board, "results", key + ".csv")
                with csv_path.open(encoding="utf8") as f:
                    outcomes = Counter(r["success"] for r in csv.DictReader(f))
                check(Counter(row["success"]) == outcomes, f"{path} differs from RUA main")
    check(set(models) == ids and new.keys() == expected and old.keys() <= new.keys(), "RUA schema changed")


def homepage(sha):
    if sha == Path("vendor/homepage.sha").read_text().strip():
        return False
    names = git("ls-tree", "-r", "--name-only", sha).splitlines()
    check(not any(re.match(r"libero[-_]?pro/", x, re.I) for x in names), "upstream has LIBERO-PRO")
    [chunk] = [p for p in names if re.fullmatch(r"assets/leaderboard-data-[\w-]+\.js", p)]
    parsed = json.loads(subprocess.check_output(["node", "scripts/sync-upstreams.mjs"],
                        input=git("show", f"{sha}:{chunk}", raw=True)))
    old = json.loads(OVERLAY.read_text("utf8"))["data"] if OVERLAY.exists() else parsed["previous"]
    new = parsed["incoming"]
    validate_homepage(old, new)
    old[INDEX]["generated"] = new[INDEX]["generated"]
    if old != new:
        OVERLAY.write_text(json.dumps({"sha": sha, "data": new}, separators=(",", ":")) + "\n", "utf8")
        git("add", OVERLAY)
    # Vite renames chunks even if only a data import's filename changed.
    def code(paths, read):
        def normalize(text):
            return re.sub(rb"-[\w-]{8}\.(js|css)\b", rb".\1", text)
        return sorted((normalize(p.encode()), normalize(read(p))) for p in paths
                      if p.startswith("assets/") and not p.startswith("assets/leaderboard-data-"))
    installed = code([p.relative_to(SITE).as_posix() for p in (SITE / "assets").iterdir()],
                     lambda p: (SITE / p).read_bytes())
    upstream = code(names, lambda p: git("show", f"{sha}:{p}", raw=True))
    return installed != upstream


def review_snapshot(base, sha, bundle):
    """Create a review-only tree without checking out or executing any files from homepage."""
    with tempfile.TemporaryDirectory() as tmp:
        env = {**os.environ, "GIT_INDEX_FILE": str(Path(tmp, "snapshot-index").resolve())}
        git("read-tree", base, env=env)
        git("rm", "--cached", "-qr", "vendor/homepage", env=env)
        git("read-tree", "--prefix=vendor/homepage/", sha, env=env)
        marker = git("hash-object", "-w", "--stdin", input=(sha + "\n").encode())
        git("update-index", "--add", "--cacheinfo", f"100644,{marker},vendor/homepage.sha", env=env)
        tree = git("write-tree", env=env)
    tip = git("commit-tree", tree, "-p", base, "-m", f"Review RUA homepage {sha}")
    allowed(base, tip, "homepage")
    git("update-ref", "refs/heads/homepage-review", tip)
    git("bundle", "create", bundle, "refs/heads/homepage-review", "^" + base)


def prepare(base, source, out, remote, env):
    npm = shutil.which("npm")
    if source in ("both", "rua"):
        git("fetch", "--no-tags", remote, "refs/heads/main:refs/remotes/rua/main",
            "refs/heads/homepage:refs/remotes/rua/homepage", stderr=subprocess.STDOUT)
        main, site = (git("rev-parse", "refs/remotes/rua/" + s) for s in ("main", "homepage"))
        print(f"RUA main {main}, homepage {site}", flush=True)
        merge_rua(base, main)
        if homepage(site):
            print(f"::warning::Review RUA homepage code at {site}. Only literal summary data can auto-publish.")
            if out:
                review_snapshot(base, site, out / "homepage.bundle")
    if source in ("both", "vla"):
        subprocess.run([npm, "run", "sync:vla"], check=True)
        git("add", "--", *VLA)
    if git("diff", "--cached", "--stat"):
        git("commit", "-m", "Sync validated leaderboard snapshots")
    tip = git("rev-parse", "HEAD")
    if tip == base:
        print("No data changes.")
        return False
    allowed(base, tip)
    subprocess.run([npm, "test"], check=True, env=env)
    subprocess.run([npm, "run", "build"], check=True, env=env)
    # Rewriting LF output after a CRLF checkout can dirty the stat cache on Windows.
    # Refresh only this generated file. A real content change still fails the check below.
    if Path(VLA[1]).is_file():
        git("add", "--", VLA[1])
    changes = git("status", "--porcelain")
    check(not changes, f"build modified the source tree\n{changes}")
    if out:
        git("bundle", "create", out / "data.bundle", "HEAD", "^" + base)
    return True


def sync(source, out=None, remote=RUA):
    check(not git("status", "--porcelain"), "start in a clean worktree")
    if out:
        check(not any(out.iterdir()), "use an empty bundle directory")
    base = git("rev-parse", "HEAD")
    # The disposable clone's origin is a local directory. Preserve the caller's Pages identity.
    env = os.environ.copy()
    if "GITHUB_REPOSITORY" not in env and "origin" in git("remote").splitlines():
        origin = git("remote", "get-url", "origin").removesuffix(".git")
        if match := re.search(r"github\.com[:/]([\w-]+/[\w.-]+)$", origin, re.I):
            env["GITHUB_REPOSITORY"] = match[1]
    # A private disposable clone means a failed merge or parser cannot touch the live copy.
    with tempfile.TemporaryDirectory(prefix=".sync-", dir=".") as directory:
        temp = Path(directory).resolve()
        git("clone", "--quiet", "--shared", "--no-checkout", ".", temp)
        with chdir(temp):
            git("checkout", "-q", "--detach", base)
            changed = prepare(base, source, out, remote, env)
        if changed and not out:
            check(git("rev-parse", "HEAD") == base, "local HEAD changed during sync")
            git("fetch", "--no-tags", temp, "HEAD")
            git("merge", "--ff-only", "FETCH_HEAD")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", default="both", choices=["both", "rua", "vla"])
    parser.add_argument("--bundles", type=Path, help="stage CI bundles instead of updating the local branch")
    parser.add_argument("--verify", choices=["homepage", "data"], help="recheck FETCH_HEAD on the writer")
    options = parser.parse_args()
    try:
        if options.verify:
            check(git("merge-base", "HEAD", "FETCH_HEAD") == git("rev-parse", "HEAD"), "stale sync")
            allowed("HEAD", "FETCH_HEAD", options.verify)
        else:
            if options.bundles:
                options.bundles.mkdir(parents=True, exist_ok=True)
            sync(options.source, options.bundles.resolve() if options.bundles else None)
    except subprocess.CalledProcessError as e:
        if e.output:
            print(e.output.decode("utf8", "replace"), file=sys.stderr)
        sys.exit(f"Sync stopped. Check the upstream diff and resolve in a review branch: {e}")
