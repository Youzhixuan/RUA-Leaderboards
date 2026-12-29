#!/usr/bin/env python3
"""Check a RUA Leaderboard submission folder and print its scores. Needs Python 3.9+ and numpy.

usage: python check.py FOLDER [CSV]      (the folder described in SUBMIT.md and in the benchmark's own guide)
Exit code 0 when the folder is ready to upload. It then also writes CSV, the file your pull request adds.
"""
import collections
import json
import math
import os
import re
import sys

import numpy as np

SUITES = {"spatial": "LIBERO-Spatial", "object": "LIBERO-Object", "goal": "LIBERO-Goal", "long": "LIBERO-Long"}
TASKS, INITS = 10, 50
SAMPLES = [f"{s}-{t:02d}-{i:02d}" for s in SUITES for t in range(TASKS) for i in range(INITS)]
# RoboDojo's dimensions and tasks. A Generalization task has 25 standard and 25 "_random" samples, any other task 50.
DIMENSIONS = {
    "Generalization": "stack_bowls push_T pack_objects_into_box fold_clothes hang_mugs sweep_blocks pour_liquid_into_cup make_toast "
                      "arrange_largest_number sort_nesting_dolls_by_size store_laptop_and_headphones stack_blocks",
    "Memory": "cover_blocks match_and_pick_from_conveyor swap_blocks swap_T press_by_number imitate_sorting_sequence",
    "Precision": "fasten_screws plug_in_charger insert_tubes pour_balls_into_vase play_Xylophone deposit_coin insert_key build_tower",
    "Long-horizon": "fill_pen_holder classify_objects put_bottles_into_dustbin play_tic_tac_toe fill_egg_holder organize_table make_kong "
                    "play_stacking_toy",
    "Open": "align_blocks general_pickup solve_equation stack_blocks_by_language classify_objects_by_language pick_from_conveyor_by_image "
            "store_tools_in_toolbox pour_by_language",
}
# How many layouts RoboDojo ships for a config (layout set 0, arx_x5), spares included: 30 for "_random" ones, else 55, but for these
LAYOUTS = {"arrange_largest_number": 30, "hang_mugs": 30, "sort_nesting_dolls_by_size": 30, "make_toast_random": 45, "deposit_coin": 60,
           "fill_egg_holder": 65, "imitate_sorting_sequence": 65, "make_kong": 65, "press_by_number": 65, "make_toast": 70, "play_tic_tac_toe": 75}
CONFIGS = {  # config: (dimension, samples, layouts)
    c: (d, 25 if d == "Generalization" else 50, LAYOUTS.get(c, 30 if c.endswith("_random") else 55))
    for d, tasks in DIMENSIONS.items() for t in tasks.split() for c in ([t, f"{t}_random"] if d == "Generalization" else [t])
}
# The real-time board: RoboDojo's tasks in which something moves by itself (a conveyor, a second arm). The world goes on while the agent thinks
REALTIME = "robodojo-realtime"
MOVING = ("match_and_pick_from_conveyor", "pick_from_conveyor_by_image", "imitate_sorting_sequence", "make_kong", "play_tic_tac_toe")
HZ = 25  # RoboDojo's control steps per second
# RoboLab-120's tasks by its own difficulty label. Their class names end in "Task".
DIFFICULTIES = {
    "Simple": "AnimalsInBin BBQSauceInBin BagelsOnPlate BananaInBowl BananaOnPlate BananaThenRubiksCube BigPumpkinInBin BowlInBin "
        "BowlStackingLeftOnRight BowlStackingRightOnLeft ButterAboveRaisin CannedFoodInBin ClampInRightBin ClutterPumpkin "
        "CoffeePotInBin CookingPickPastaTool FoodPacking1Boxes FoodPacking1Cans FoodPacking2Boxes FoodPacking2Cans "
        "FruitsGreenLimesOnPlate FruitsMoving FruitsMovingOrangeOrLime FruitsOnion FruitsOnionToPlate GrabABagel GrabAFruit "
        "JugsOnShelf KeyboardOutOfBin LargerObjectRaisinBoxInBin MouseOnKeyboard MoveBananaToBagelPlate MustardAboveRaisin "
        "MustardInLeftBin MustardInRightBin OneBottleInSquarePail OneBottleOnShelf PhoneOrRemoteInBin PickDrill PickGlasses "
        "PickOrangeObject PickUpGreenObject PutBowlOnShelfTop RecycleCarton RecycleCartonsOnBox RedDishesInBin RubiksCube "
        "RubiksCubeAndBanana RubiksCubeOrBanana RubiksCubeThenBanana SauceBottlesCrate SmallPumpkinInBin "
        "SmallerObjectButterInBin SmartphoneInBin TakeMeasuringSpoonOut ThrowAwayApple ThrowAwaySnacks ToolsPickingDrill "
        "ToolsPickingHammer ToyInBin WhiteMugsInBin WoodSpatulaToBowl YellowAndWhiteObjectsInBin YogurtInBowl",
    "Moderate": "AppleAndYogurtInBowl BananasInBinOneMore BananasInBinThreeTotal BananasInCrate BananasOutOfBin ClutterPlastic "
        "CookingClearPlate DishesInBin FoodPacking3Boxes FoodPacking3Cans FoodPackingByColor FruitsOrangesOnPlate "
        "HammersInLeftBin MarkerInMug NonHammerToolsInRightBin PickUpBluePitcher PinkSpoonInPot PutMugsOnShelf "
        "PutTwoMugsOnShelf RecycleCartonsVerticalCrate RedItemsInBin ReorientJug ReorientRedMug ReorientWhiteMugs "
        "RubiksCubeBehindBowl RubiksCubeInFrontOfBowl RubiksCubeLeftOfBowl RubiksCubeRightOfBowl SpoonInMug Stack3RubiksCube "
        "StackWhiteMugs StackYellowOnRed TakeMugsOffOfShelf TakeSpatulaOffShelf ToolOrganization ToolOrganizationBoth "
        "UnstackRubiksCube UtensilsInMug WhiteMugInCenterOfTable",
    "Complex": "BlackItemsInBin BlockStackingOrderAgnostic BlockStackingSpecifiedOrder BlocksInBin CleanUpToys ClearOrganicObjects "
        "CondimentsInBin CubesAndBlocksInBin ElectronicsInBin FruitsOnPlate FruitsOnPlate3 GreenSpoonsInPot "
        "PlasticBottlesInSquarePail ReorientAllMugs RubiksCubesInBin SpoonsInPot ToolsPickingAllHammers",
}
RUNS = 10  # of each RoboLab task
DIFFICULTY = {f"{t}Task": d for d, tasks in DIFFICULTIES.items() for t in tasks.split()}
ATTEMPTS = 3  # of a RoboDojo sample whose simulator crashed
REQUIRED = {
    "libero": {
        "agent": ("name", "params", "interface"),
        "protocol": ("max_steps", "sampling", "trained_on_eval_init_states"),
        "software": ("libero", "robosuite", "mujoco"),
    },
    "robodojo": {
        "agent": ("name", "params", "interface"),
        "protocol": ("sampling", "trained_on_eval_init_states", "replaced_layouts"),
        "software": ("robodojo", "robodojo_assets", "isaac_sim"),
    },
    REALTIME: {
        "agent": ("name", "params", "interface"),
        "protocol": ("sampling", "trained_on_eval_init_states", "replaced_layouts", "hardware"),
        "software": ("robodojo", "robodojo_assets", "isaac_sim"),
    },
    "robolab": {
        "agent": ("name", "params", "interface"),
        "protocol": ("runs_per_task", "instruction_type", "sampling", "trained_on_eval_init_states"),
        "software": ("robolab", "isaac_sim", "isaac_lab"),
    },
}
EXAMPLE = {"libero": "spatial-00-07", "robodojo": "stack_bowls-07", REALTIME: "make_kong-07", "robolab": "BananaInBowlTask-07"}
INTERFACES = ("json", "code", "mcp")
EVALUATION = ("gpus", "hours", "latency", "code", "notes")  # all optional
# Fork change: publish badges alongside the Pages site.
REPO = os.environ.get("GITHUB_REPOSITORY", "Youzhixuan/RUA-Leaderboards")
OWNER, PROJECT = REPO.split("/")
SITE = os.environ.get("SITE_URL", f"https://{OWNER.lower()}.github.io/{PROJECT}").rstrip("/")
BADGES = f"{SITE}/badges"
SHOW = 5  # examples printed per kind of problem

errors, warnings = collections.defaultdict(list), collections.defaultdict(list)


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def is_step(x):
    """A step count: an integer from 0 (True and False are not counts)."""
    return type(x) is int and x >= 0


def is_text(x):
    return isinstance(x, str) and bool(x.strip())


def is_positive(x):
    return type(x) in (int, float) and math.isfinite(x) and x > 0


def check_evaluation(run):
    """Check what may be left out: how the run was made. Only what is given has to be right."""
    for name, version in (run.get("software") if isinstance(run.get("software"), dict) else {}).items():
        if version not in (None, "", {}) and not is_text(version):
            errors['submission.json: a version in "software" must be text, e.g. "2.8.0"'].append(f"{name}: {version!r}")
    e = run.get("evaluation")
    if e is None:
        return
    if not isinstance(e, dict):
        errors["submission.json: must be an object with fields"].append("evaluation")
        return
    unknown = [k for k in e if k not in EVALUATION]
    if unknown:
        warnings[f"submission.json: evaluation has only {', '.join(EVALUATION)}; the rest is not shown"] += unknown
    gpus = e.get("gpus")
    if gpus is not None and not (objects(gpus) and gpus and all(is_text(g.get("model")) and is_step(g.get("count")) and g["count"] for g in gpus)):
        errors['submission.json: evaluation.gpus must be a list like [{"model": "NVIDIA A100 80GB", "count": 8}]'].append(repr(gpus))
    hours = e.get("hours")
    if hours is not None and not is_positive(hours):
        errors["submission.json: evaluation.hours must be a number above 0"].append(repr(hours))
    latency = e.get("latency")
    if latency is not None and not (isinstance(latency, dict) and is_positive(latency.get("seconds_per_action")) and is_text(latency.get("hardware"))):
        errors['submission.json: evaluation.latency needs both, like {"seconds_per_action": 1.8, "hardware": "1 x NVIDIA A100 80GB, 8 rollouts at a time"}'].append(repr(latency))
    code = e.get("code")
    if code is not None:
        repo, commit = (code.get("repo"), code.get("commit")) if isinstance(code, dict) else (None, None)
        if not is_text(repo) or not re.fullmatch(r"https://[^/\s]+/[^\s?#]+", repo) or re.search(r"/(tree|blob|commit)/", repo):
            errors["submission.json: evaluation.code.repo must be the repository's https address, without a branch"].append(repr(repo))
        if not is_text(commit) or not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit):
            errors["submission.json: evaluation.code.commit must be the full hash (git rev-parse HEAD)"].append(repr(commit))
    if e.get("notes") is not None and not isinstance(e["notes"], str):
        errors["submission.json: evaluation.notes must be text"].append(repr(e["notes"]))


def check_run(root):
    """Check submission.json. Returns the benchmark, and its protocol as far as the other checks need it: the step limit of each
    suite for LIBERO ({} if it gives none we can use), the replaced layouts for RoboDojo, the runs of each task for RoboLab."""
    try:
        run = load(f"{root}/submission.json")
    except (OSError, ValueError) as e:
        errors["submission.json cannot be read"].append(str(e))
        return "libero", {}
    if not isinstance(run, dict):
        errors["submission.json: must be a JSON object"].append(type(run).__name__)
        return "libero", {}
    bench = run.get("benchmark")
    if not isinstance(bench, str) or bench not in REQUIRED:
        errors[f'submission.json: "benchmark" must be one of {", ".join(REQUIRED)}'].append(repr(bench))
        bench = "libero"
    check_evaluation(run)
    parts = {}
    for part, keys in REQUIRED[bench].items():
        parts[part] = run.get(part) or {}
        if not isinstance(parts[part], dict):
            errors["submission.json: must be an object with fields"].append(part)
            parts[part] = {}
            continue
        for k in keys:
            if parts[part].get(k) in (None, "", {}):
                errors["submission.json: missing field"].append(f"{part}.{k}")
    kind = parts["agent"].get("interface")
    if kind and kind not in INTERFACES:
        errors[f"submission.json: agent.interface must be one of {', '.join(INTERFACES)}"].append(repr(kind))
    trained = parts["protocol"].get("trained_on_eval_init_states")
    if trained not in (None, "", {}) and not isinstance(trained, bool):
        errors["submission.json: protocol.trained_on_eval_init_states must be true or false"].append(repr(trained))
    hardware = parts["protocol"].get("hardware")
    if bench == REALTIME and hardware not in (None, "", {}) and not is_text(hardware):
        errors['submission.json: protocol.hardware must be text, e.g. "1 x NVIDIA A100 80GB, one rollout at a time"'].append(repr(hardware))
    if bench in ("robodojo", REALTIME):
        return bench, check_replaced(parts["protocol"].get("replaced_layouts"), MOVING if bench == REALTIME else CONFIGS)
    if bench == "robolab":
        return bench, check_runs(parts["protocol"])
    limits = parts["protocol"].get("max_steps")
    if limits in (None, "", {}):
        return bench, {}
    if not isinstance(limits, dict) or not all(is_step(limits.get(s)) and limits[s] for s in SUITES):
        errors[f"submission.json: protocol.max_steps needs a step limit for each of {', '.join(SUITES)}"].append(repr(limits))
        return bench, {}
    return bench, limits


def is_layout(sample):
    """Whether RoboDojo ships this layout: <config>-<layout, two digits>."""
    m = re.fullmatch(r"(\w+)-(\d\d)", sample) if isinstance(sample, str) else None
    return bool(m) and m[1] in CONFIGS and int(m[2]) < CONFIGS[m[1]][2]


def check_replaced(replaced, configs):
    if replaced in (None, "", {}):
        return set()  # reported as missing already
    if not isinstance(replaced, list) or not all(map(is_layout, replaced)):
        errors['submission.json: protocol.replaced_layouts must be a list of samples, e.g. ["fill_egg_holder-00"], or []'].append(repr(replaced)[:200])
        return set()
    other = [s for s in replaced if s.rsplit("-", 1)[0] not in configs]
    if other:
        errors["submission.json: protocol.replaced_layouts has layouts of tasks that are not on this board"] += other
    for c in configs:
        _, n, layouts = CONFIGS[c]
        gone = sum(s.rsplit("-", 1)[0] == c for s in set(replaced))
        if gone > layouts - n:  # else the run would pass with fewer samples than the others
            errors["submission.json: more layouts replaced than RoboDojo has spare ones. Open an issue before you submit"].append(f"{c}: {gone}, {layouts - n} spare")
    return set(replaced)


def check_runs(protocol):
    kind = protocol.get("instruction_type")
    if kind not in (None, "", {}, "default"):
        errors['submission.json: protocol.instruction_type must be "default", RoboLab\'s own wording'].append(repr(kind))
    runs = protocol.get("runs_per_task")
    if runs in (None, "", {}):
        return RUNS  # reported as missing already
    if runs != RUNS:
        errors[f"submission.json: protocol.runs_per_task must be {RUNS}. A submission has all {RUNS * len(DIFFICULTY):,} samples"].append(repr(runs))
    return RUNS


def robodojo_samples(replaced, configs=CONFIGS):
    """The samples of a run: each config's first layouts, where the next spare one stands in for each unstable one."""
    return [f"{c}-{i:02d}" for c, (_, n, layouts) in ((c, CONFIGS[c]) for c in configs)
            for i in [i for i in range(layouts) if f"{c}-{i:02d}" not in replaced][:n]]


def check_results(root, bench, samples, limits):
    rows = {}
    try:
        with open(f"{root}/results.jsonl", encoding="utf-8") as f:
            lines = f.read().splitlines()
    except (OSError, ValueError) as e:
        errors["results.jsonl cannot be read"].append(str(e))
        return rows
    known = set(samples)
    for n, line in enumerate(lines, 1):
        if not line.strip():
            continue
        try:
            r = json.loads(line)
            s = r["sample"]
        except (ValueError, KeyError, TypeError):
            errors['results.jsonl: not a JSON object with a "sample"'].append(f"line {n}")
            continue
        if bench in ("robodojo", REALTIME) and is_layout(s) and s not in known:
            errors["results.jsonl: not one of the run's layouts (a spare one only stands in for one in protocol.replaced_layouts)" if bench == "robodojo" or s.rsplit("-", 1)[0] in MOVING
                   else "results.jsonl: not a task of the real-time board"].append(s)
        elif not isinstance(s, str) or s not in known:
            errors[f"results.jsonl: unknown sample (expected e.g. {EXAMPLE[bench]})"].append(str(s))
        elif s in rows:
            errors["results.jsonl: sample listed twice"].append(s)
        elif not isinstance(r.get("success"), bool) or not is_step(r.get("steps")):
            errors['results.jsonl: needs "success" (true/false) and "steps" (integer)'].append(s)
        elif bench != "libero" and not (type(r.get("score")) in (int, float) and (r["score"] == 1 if r["success"] else 0 <= r["score"] <= 1)):
            errors['results.jsonl: needs the benchmark\'s "score", from 0 to 1, and 1 for a success'].append(f"{s}: {r.get('score')!r}")
        elif bench == "robolab" and "replay" in r and not is_replay(r["replay"]):
            errors['results.jsonl: "replay" must be like {"calls_the_same": 12, "success": false}'].append(f"{s}: {r['replay']!r}")
        elif bench in ("robodojo", REALTIME) and r.get("attempt") is not None and not (is_step(r["attempt"]) and 1 <= r["attempt"] <= ATTEMPTS):
            errors[f'results.jsonl: "attempt" must be from 1 to {ATTEMPTS}'].append(f"{s}: {r['attempt']!r}")
        else:
            rows[s] = r
            limit = limits.get(s.split("-")[0])
            if limit and r["steps"] > limit:
                errors["results.jsonl: more steps than protocol.max_steps allows"].append(f"{s}: {r['steps']} of {limit}")
    return rows


def is_replay(x):
    return isinstance(x, dict) and is_step(x.get("calls_the_same")) and isinstance(x.get("success"), bool)


def objects(x):
    """Whether x is a list of JSON objects."""
    return isinstance(x, list) and all(isinstance(y, dict) for y in x)


def check_image(root, x, where):
    path = x.get("path")
    if not path:
        warnings["traces: camera image without a file (the site then shows the text only)"].append(where)
    elif not isinstance(path, str) or os.path.isabs(path) or ".." in path.split("/"):
        errors["traces: image path must be relative to the folder and stay inside it"].append(f"{where}: {path}")
    elif not os.path.isfile(f"{root}/{path}"):
        errors["traces: image file missing"].append(f"{where}: {path}")


def steps_of(seconds):
    """How many control steps the world goes on in this time, as realtime.py counts them."""
    return math.ceil(round(seconds * HZ, 6))


def check_waits(s, turns, steps):
    """The real-time board: every reply took time, and the world went on for as long. Returns for each recorded row whether the
    agent was thinking then, as the trace has it, or None if the trace is not in order."""
    if not turns:  # a sample whose simulator failed in every attempt does not get here
        errors["traces: no turns, but the simulator did not fail"].append(s)
        return None
    good, rows, done, ended = True, [False], 0, 0
    last = [(i, len(t["waits"]) - 1) for i, t in enumerate(turns) if isinstance(t, dict) and objects(t.get("waits")) and t["waits"]][-1:]
    for i, t in enumerate(turns):
        where = f"{s} turn {i}"
        waits = t.get("waits") if isinstance(t, dict) else None
        if not objects(waits) or not any(w.get("for") == "model" for w in waits):
            errors['traces: a turn needs "waits", with one for "model": how long the reply took'].append(where)
            good = False
            continue
        spans = [c["steps"] for c in (t.get("calls") if objects(t.get("calls")) else []) if isinstance(c.get("steps"), list) and len(c["steps"]) == 2 and all(map(is_step, c["steps"]))]
        for k, w in enumerate(waits):
            seconds, at, n = w.get("seconds"), w.get("at"), w.get("steps")
            if not (is_text(w.get("for")) and (is_positive(seconds) or (type(seconds) in (int, float) and seconds == 0 and w["for"] != "model")) and is_step(at) and is_step(n)):
                errors['traces: a wait must be like {"for": "model", "seconds": 1.84, "at": 29, "steps": 46}'].append(f"{where}: {w!r}"[:160])
                good = False
                continue
            if not max(done, ended) <= at <= steps or (k == 0 and spans and at > spans[0][0]):
                errors['traces: a wait\'s "at" is out of order (the steps the agent had used when the wait began)'].append(f"{where}: {at}")
                good = False
                continue
            due = steps_of(seconds)
            # the episode may end while the agent thinks, which cuts its last wait short: then nothing moves after it
            if n != due and not (n < due and (i, k) == last[0] and i == len(turns) - 1 and at == steps):
                errors[f"traces: the world must go on for as long as the wait took, {HZ} steps a second, rounded up"].append(f"{where}: {n} steps for {seconds} s, not {due}")
            rows += [False] * (at - done) + [True] * n
            done = at
        ended = max([ended, *(b for _, b in spans)])
    return rows + [False] * (steps - done) if good else None


def check_trace(root, s, steps, realtime=False):
    """Returns the rows in which the agent was thinking, for the real-time board (check_waits)."""
    try:
        trace = load(f"{root}/traces/{s}.json")
        turns = trace["turns"]
    except FileNotFoundError:
        errors["traces/<sample>.json missing"].append(s)
        return
    except (OSError, ValueError, KeyError, TypeError) as e:
        errors['traces: not a JSON object with "turns"'].append(f"{s} ({type(e).__name__})")
        return
    if trace.get("sample") != s:
        errors['traces: "sample" does not match the file name'].append(f"{s}: {trace.get('sample')!r}")
    if not isinstance(trace.get("instruction"), str) or not trace["instruction"].strip():
        errors['traces: needs the task\'s "instruction"'].append(s)
    if not isinstance(turns, list):
        errors['traces: "turns" must be a list'].append(f"{s}: {type(turns).__name__}")
        return
    if not turns and steps:
        errors["traces: no turns, but the rollout ran steps"].append(f"{s}: {steps} steps")
    at = 0
    for i, t in enumerate(turns):
        where = f"{s} turn {i}"
        if not isinstance(t, dict) or not objects(t.get("input")) or not isinstance(t.get("output"), str):
            errors['traces: a turn needs "input" (list of objects) and "output" (text)'].append(where)
            continue
        calls = t.get("calls") or []
        if not objects(calls) or not all(objects(c.get("images") or []) for c in calls):
            errors['traces: "calls", and the "images" of a call, must be lists of objects'].append(where)
            continue
        for x in t["input"] + [x for c in calls for x in c.get("images") or []]:
            if x.get("type") != "text":
                check_image(root, x, where)
        for c in calls:
            if not c.get("name"):
                errors['traces: a call needs a "name"'].append(where)
            if c.get("steps") is None:
                continue
            if not isinstance(c["steps"], list) or len(c["steps"]) != 2 or not all(map(is_step, c["steps"])):
                errors['traces: call "steps" must be two integers, [first, last]'].append(f"{where}: {c['steps']!r}")
                continue
            a, b = c["steps"]
            if not at <= a <= b <= steps:
                errors['traces: call "steps" out of order or past the end'].append(f"{where}: [{a}, {b}] of {steps}")
            else:
                at = b
    return check_waits(s, turns, steps) if realtime else None


def check_states(root, s, steps):
    try:
        with np.load(f"{root}/states/{s}.npz") as z:
            missing = [k for k in ("states", "body_pos", "body_quat") if k not in z]
            if missing:
                errors["states: array missing"].append(f"{s}: {', '.join(missing)}")
                return
            x, pos, quat = z["states"], z["body_pos"], z["body_quat"]
    except FileNotFoundError:
        errors["states/<sample>.npz missing"].append(s)
        return
    except Exception as e:  # noqa: BLE001  (a damaged zip raises many kinds)
        errors["states: cannot be read"].append(f"{s} ({type(e).__name__})")
        return
    if pos.ndim != 2 or pos.shape[1] != 3 or quat.shape != (len(pos), 4) or not len(pos):
        errors["states: body_pos and body_quat need one row per body, of 3 and 4 numbers"].append(f"{s}: {pos.shape} and {quat.shape}")
    elif pos.dtype.kind != "f" or quat.dtype.kind != "f" or not (np.isfinite(pos).all() and np.isfinite(quat).all()):
        errors["states: body_pos and body_quat must be finite floats"].append(s)
    if x.ndim != 2 or len(x) != steps + 1:
        errors["states: needs steps + 1 rows (the start, then one per control step)"].append(f"{s}: {x.shape} for {steps} steps")
    elif x.shape[1] < 3:
        errors["states: a row is the whole flattened state (time, positions, velocities)"].append(f"{s}: {x.shape[1]} columns")
    elif x.dtype != np.float64:
        errors["states: must be float64"].append(f"{s}: {x.dtype}")
    elif not np.isfinite(x).all():
        errors["states: NaN or infinity"].append(s)
    elif steps and not (np.diff(x[:, 0]) > 0).all():
        errors["states: simulator time (column 0) must increase"].append(s)


def check_robodojo_states(root, s, r, realtime=False, waiting=None):
    """What recorder.py wrote: everything that moved, and the scene as the episode began. On the real-time board the rows in which
    the agent was thinking are left out of the count, and have to be where the trace says (WAITING)."""
    steps = r["steps"]
    try:
        with open(f"{root}/scenes/{s}.usdc", "rb") as f:
            if f.read(8) != b"PXR-USDC":
                errors["scenes: not a binary USD file"].append(s)
    except FileNotFoundError:
        errors["scenes/<sample>.usdc missing"].append(s)
    except OSError as e:
        errors["scenes: cannot be read"].append(f"{s} ({type(e).__name__})")
    try:
        with np.load(f"{root}/states/{s}.npz") as z:
            missing = [k for k in ("bodies", "poses", "velocities", "frames", "frame_poses", "actions", "scores") if k not in z]
            if missing:
                errors["states: array missing (is it recorder.py's file?)"].append(f"{s}: {', '.join(missing)}")
                return
            thought = z["waiting"] if "waiting" in z else None
            if not realtime and thought is not None and thought.any():
                errors[f"states: the world went on while the agent was thinking: this belongs on the real-time board ({REALTIME})"].append(s)
                return
            if realtime:
                if thought is None or thought.dtype != bool or thought.ndim != 1:
                    errors['states: no "waiting" array (was realtime.py used?)'].append(s)
                    return
                if int((~thought).sum()) != steps + 1:
                    errors["states: needs steps + 1 rows besides those in which the agent was thinking"].append(f"{s}: {int((~thought).sum())} for {steps} steps")
                elif waiting is not None and thought.tolist() != waiting:
                    errors["states: the agent was thinking in other rows than the trace's waits say"].append(f"{s}: {int(thought.sum())} rows, {sum(waiting)} in the trace")
                given = z["actions"]
                if len(given) and given.ndim != 2:
                    errors["states: actions must be one row per step"].append(f"{s}: {given.shape}")
                elif len(given) == len(thought) - 1 > 1:
                    still = ((given[1:] == given[:-1]) | (np.isnan(given[1:]) & np.isnan(given[:-1]))).all(axis=1)
                    if not still[thought[2:]].all():
                        errors["states: the robot must keep its last command while the agent is thinking"].append(f"{s}: {int((~still[thought[2:]]).sum())} rows")
                steps = len(thought) - 1
            bodies = len(z["bodies"])
            for k in z.files:
                x = z[k]
                # an agent may command joints at one step and a pose at another: NaN stands for the kind not given
                fine = np.isfinite(x).any(axis=-1).all() and not np.isinf(x).any() if k == "actions" and len(x) else x.dtype.kind != "f" or np.isfinite(x).all()
                if k != "scores" and not fine:
                    errors["states: NaN or infinity"].append(f"{s}: {k}")
                if k == "poses":
                    if x.shape != (steps + 1, bodies, 7) or x.dtype != np.float32:
                        errors["states: poses must be float32, one row per step and one for the start, of 7 numbers per body"].append(
                            f"{s}: {x.dtype} {x.shape} for {steps} steps, {bodies} bodies")
                    elif np.abs(np.linalg.norm(x[:, :, 3:], axis=-1) - 1).max(initial=0) > 1e-3:
                        errors["states: orientations must be unit quaternions"].append(s)
                    continue
                rows = steps + 1 if k in ("velocities", "scores") or re.fullmatch(r"joints/\d+/(positions|velocities|targets)|points/\d+/(lengths|to_world)", k) else None
                if k == "actions":
                    rows = steps
                elif k == "frame_poses" and len(z["frames"]):
                    rows = steps + 1
                elif re.fullmatch(r"points/\d+/values", k):
                    lengths = k.replace("values", "lengths")
                    rows = int(z[lengths].sum()) if lengths in z else steps + 1
                if rows is not None and len(x) != rows:
                    errors["states: wrong number of rows"].append(f"{s}: {k} has {len(x)}, not {rows}")
                elif k == "scores" and not r["success"] and abs(x[-1] / 100 - r["score"]) > 1e-3:
                    warnings["results.jsonl: a failure's score is not the process score recorded last"].append(f"{s}: {r['score']}, recorded {x[-1] / 100:g}")
    except FileNotFoundError:
        errors["states/<sample>.npz missing"].append(s)
    except Exception as e:  # noqa: BLE001  (a damaged zip raises many kinds)
        errors["states: cannot be read"].append(f"{s} ({type(e).__name__})")


def check_robolab_states(root, s, r):
    """What recorder.py wrote: everything that moves, and the task's scene, which all its runs share."""
    steps, task = r["steps"], s.rsplit("-", 1)[0]
    try:
        with open(f"{root}/scenes/{task}.usdc", "rb") as f:
            if f.read(8) != b"PXR-USDC":
                errors["scenes: not a binary USD file"].append(task)
    except FileNotFoundError:
        errors["scenes/<task>.usdc missing"].append(task)
    except OSError as e:
        errors["scenes: cannot be read"].append(f"{task} ({type(e).__name__})")
    try:
        with np.load(f"{root}/states/{s}.npz") as z:
            missing = [k for k in ("bodies", "poses", "velocities", "actions", "scores", "task", "ended") if k not in z]
            if missing:
                errors["states: array missing (is it recorder.py's file?)"].append(f"{s}: {', '.join(missing)}")
                return
            if str(z["task"]) != task:
                errors["states: recorded in another task"].append(f"{s}: {z['task']}")
            for k in z.files:
                x = z[k]
                if x.dtype.kind == "f" and not np.isfinite(x).all():
                    errors["states: NaN or infinity"].append(f"{s}: {k}")
                if k == "poses":
                    if x.shape != (steps + 1, len(z["bodies"]), 7) or x.dtype != np.float32:
                        errors["states: poses must be float32, one row per step and one for the start, of 7 numbers per body"].append(
                            f"{s}: {x.dtype} {x.shape} for {steps} steps, {len(z['bodies'])} bodies")
                    elif np.abs(np.linalg.norm(x[:, :, 3:], axis=-1) - 1).max(initial=0) > 1e-3:
                        errors["states: orientations must be unit quaternions"].append(s)
                    continue
                rows = steps if k == "actions" else steps + 1 if k in ("velocities", "scores") or re.fullmatch(r"joints/\d+/(positions|velocities|targets)", k) else None
                if rows is not None and len(x) != rows:
                    errors["states: wrong number of rows"].append(f"{s}: {k} has {len(x)}, not {rows}")
            passed = (r.get("replay") or r)["success"]
            if (str(z["ended"]) == "success") != passed:
                errors["states: the recording ended otherwise than results.jsonl says"].append(f"{s}: recorded {str(z['ended']) or 'no end'!r}")
            elif not passed and "replay" not in r and len(z["scores"]) and abs(float(z["scores"][-1]) - r["score"]) > 1e-3:
                warnings["results.jsonl: a failure's score is not the subtask score recorded last"].append(f"{s}: {r['score']}, recorded {float(z['scores'][-1]):g}")
    except FileNotFoundError:
        errors["states/<sample>.npz missing"].append(s)
    except Exception as e:  # noqa: BLE001  (a damaged zip raises many kinds)
        errors["states: cannot be read"].append(f"{s} ({type(e).__name__})")


def report(kind, found):
    for what, where in found.items():
        more = f", … {len(where) - SHOW} more" if len(where) > SHOW else ""
        print(f"{kind}  {what}  [{len(where)}]\n       {', '.join(where[:SHOW])}{more}")


def one(x):
    """One decimal, halves up, as the site rounds."""
    return f"{int(x * 10 + 0.5) / 10:5.1f}"


def print_libero(rows):
    rates = []
    for s, name in SUITES.items():
        got = [r["success"] for k, r in rows.items() if k.startswith(f"{s}-")]
        rates.append(100 * sum(got) / len(got) if got else 0)
        print(f"{name:<16}{one(rates[-1])}   {sum(got)} / {len(got)}")
    print(f"{'Average':<16}{one(sum(rates) / len(rates))}   {sum(r['success'] for r in rows.values())} / {len(rows)}")


def print_robodojo(rows):
    """Success rate and score per dimension. The board's average is over all samples; RoboDojo's own leaves out Open."""
    print(f"{'':<16}success  score")
    counted = []
    for d in DIMENSIONS:
        got = [r for k, r in rows.items() if CONFIGS[k.rsplit("-", 1)[0]][0] == d]
        both = [100 * sum(r[k] for r in got) / len(got) if got else 0 for k in ("success", "score")]
        if d != "Open":
            counted.append(both)
        print(f"{d:<16}{one(both[0])}    {one(both[1])}   {sum(r['success'] for r in got)} / {len(got)}")
    average = [100 * sum(r[k] for r in rows.values()) / len(rows) if rows else 0 for k in ("success", "score")]
    print(f"{'Average':<16}{one(average[0])}    {one(average[1])}   {sum(r['success'] for r in rows.values())} / {len(rows)}")
    own = [sum(x) / len(counted) for x in zip(*counted)]
    print(f"{'Without Open':<16}{one(own[0])}    {one(own[1])}   RoboDojo's own average, over the other four")


def print_realtime(rows, thinking):
    """Success rate and score per task and over all samples, and how long the agent took. THINKING: seconds of every wait, by sample."""
    print(f"{'':<32}success  score")
    for name in (*MOVING, "Average"):
        got = [r for k, r in rows.items() if name in ("Average", k.rsplit("-", 1)[0])]
        both = [100 * sum(r[k] for r in got) / len(got) if got else 0 for k in ("success", "score")]
        print(f"{name:<32}{one(both[0])}    {one(both[1])}   {sum(r['success'] for r in got)} / {len(got)}")
    if thinking:
        turns = [x for waits in thinking.values() for x in waits]
        print(f"The agent thought {np.median(turns):.2f} s a turn (median), {np.median([sum(x) for x in thinking.values()]):.1f} s a sample")


def print_robolab(rows):
    """Success rate and score over all samples, as RoboLab reports them, and per difficulty."""
    print(f"{'':<16}success  score")
    for name in (*DIFFICULTIES, "All"):
        got = [r for k, r in rows.items() if name in ("All", DIFFICULTY[k.rsplit("-", 1)[0]])]
        both = [100 * sum(r[k] for r in got) / len(got) if got else 0 for k in ("success", "score")]
        print(f"{name:<16}{one(both[0])}    {one(both[1])}   {sum(r['success'] for r in got)} / {len(got)}")
    replays = sum("replay" in r for r in rows.values())
    if replays:
        print(f"{replays} recordings were made afterwards and differ from the run: the site marks them")


def check_readme(root, bench, expected_id=None, agent_name=None):
    """Check the Hugging Face dataset card: leaderboard link, pre-placed rank badge and agent name."""
    try:
        with open(f"{root}/README.md", encoding="utf-8") as f:
            text = f.read()
    except FileNotFoundError:
        errors["README.md missing (add a dataset card for Hugging Face; see SUBMIT.md#readmemd)"].append("README.md")
        return
    except (OSError, ValueError) as e:
        errors["README.md cannot be read"].append(str(e))
        return
    if not text.strip():
        errors["README.md is empty (add a dataset card for Hugging Face; see SUBMIT.md#readmemd)"].append("README.md")
        return
    if SITE not in text:
        warnings[f"README.md: link to the RUA Leaderboard website ({SITE}/)"].append("README.md")
    m = re.search(rf"{re.escape(BADGES)}/{bench}/([a-z0-9-]+)\.svg\b", text)
    if not m:
        warnings[f"README.md: include the rank badge ({BADGES}/{bench}/<id>.svg, with your agent's id)"].append("README.md")
    else:
        badge_id = m.group(1)
        page = f"{SITE}/model/{badge_id}" if bench == "libero" else f"{SITE}/{bench}/model/{badge_id}"
        if not re.search(rf"{re.escape(page)}/?(?![a-z0-9-])", text):
            warnings[f"README.md: link the badge to the agent's page ({page}/)"].append("README.md")
        if expected_id and re.fullmatch(r"[a-z0-9-]+", expected_id) and badge_id != expected_id:
            warnings[f"README.md: badge id ({badge_id}) differs from CSV name ({expected_id}); both should match agents.json"].append("README.md")
    if agent_name and agent_name.lower() not in text.lower():
        warnings[f"README.md: does not mention the agent's name ({agent_name})"].append("README.md")


def main():
    if len(sys.argv) not in (2, 3) or not os.path.isdir(sys.argv[1]):
        sys.exit(__doc__)
    root = sys.argv[1].rstrip("/")
    bench, protocol = check_run(root)
    agent_name = None
    try:
        agent = load(f"{root}/submission.json").get("agent")
        if isinstance(agent, dict) and is_text(agent.get("name")):
            agent_name = agent["name"].strip()
    except (OSError, ValueError, AttributeError):
        pass
    expected_id = os.path.splitext(os.path.basename(sys.argv[2]))[0] if len(sys.argv) == 3 else None
    check_readme(root, bench, expected_id, agent_name)
    realtime = bench == REALTIME
    robodojo = bench == "robodojo" or realtime
    samples = robodojo_samples(protocol, MOVING if realtime else CONFIGS) if robodojo else [f"{t}-{i:02d}" for t in sorted(DIFFICULTY) for i in range(protocol)] if bench == "robolab" else SAMPLES
    rows = check_results(root, bench, samples, protocol if bench == "libero" else {})
    missing = [s for s in samples if s not in rows]
    if missing:
        errors["results.jsonl: sample missing (count a crashed rollout as a failure)"] += missing
    thinking = {}
    for s, r in rows.items():
        if robodojo and r.get("end_reason") == "error" and not r["steps"] and not r["success"]:
            warnings["no recording, because the simulator failed in every attempt (this counts as a failure)"].append(s)
            continue
        waiting = check_trace(root, s, r["steps"], realtime)
        if waiting:
            thinking[s] = [sum(w["seconds"] for w in t["waits"]) for t in load(f"{root}/traces/{s}.json")["turns"]]
        if robodojo:
            check_robodojo_states(root, s, r, realtime, waiting)
        elif bench == "robolab":
            check_robolab_states(root, s, r)
        else:
            check_states(root, s, r["steps"])

    report("WARN ", warnings)
    report("ERROR", errors)
    if realtime:
        print_realtime(rows, thinking)
    else:
        {"libero": print_libero, "robodojo": print_robodojo, "robolab": print_robolab}[bench](rows)
    print("NOT READY: fix the errors above" if errors else "READY to upload")
    if len(sys.argv) == 3 and not errors:
        with open(sys.argv[2], "w", newline="", encoding="utf-8") as f:
            f.write("sample,success\n" + "".join(f"{s},{rows[s]['success']:d}\n" for s in samples))
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
