"""Answers moves with splendor-puffer. Experiment only, runs on GitHub Actions: see docs/puffer-plan.md.
     python tests/puffer-server.py <splendor-puffer folder>      one JSON request a line in, one JSON answer a line out

Two separate tables:
  view   filled from what the seat to move may see (js view -> tests/puffer-bridge.mjs). Every decision is made here.
  truth  only for `check`: follows the real game with its real decks, to compare the two rule books turn by turn.
"""
import json
import sys
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402

torch.set_num_threads(1)
from env import binding  # noqa: E402
from env.splendor_env import OBS_DIM, SplendorEnv  # noqa: E402
from eval import load_wrapped_policy  # noqa: E402
from neural_puct import NeuralPUCTAgent  # noqa: E402


def table():
    e = SplendorEnv(num_envs=1, opponent="external", auto_reset=False, log_interval=0)
    e.reset_deals([1], [0])
    return e


policy, sha = load_wrapped_policy(ROOT / "checkpoints" / "r4_official_g10.pt", obs_dim=OBS_DIM)
view, truth = table(), table()
agent = NeuralPUCTAgent(policy, num_envs=1, max_sims=1024)
ON = np.ones(1, dtype=bool)


def pick(env, sims, seed):
    return int(agent.select_actions(env, ON, sims, np.array([int(seed)], dtype=np.uint64))[0])


def handle(q):
    op = q["op"]
    if op == "hello":
        return {"cards": binding.get_cards(), "nobles": binding.get_nobles(), "sha": sha,
                "params": sum(p.numel() for p in policy.parameters()), "torch": torch.__version__}
    if op == "act":
        view.set_state(q["state"])
        return {"a": pick(view, q["sims"], q["seed"])}
    if op == "truth":
        truth.set_state(q["state"])
        return {}
    if op == "step":  # the real game moves on; an action their rules forbid is an error
        for a in q["actions"]:
            if not truth.get_state()["legal_mask"][a]:
                return {"error": f"action {a} is not legal in their rules"}
            truth.step(np.array([a], dtype=np.int32))
        return {}
    if op == "compare":  # same public facts, same legal moves, same input to the net, same answer
        view.set_state(q["state"])
        a, b = view.get_state(), truth.get_state()
        keys = ["bank", "board", "deck_top", "nobles", "current_player", "phase", "half_turns", "final_round", "done", "legal_mask"]
        bad = [k for k in keys if a[k] != b[k]]
        for i in (0, 1):
            for k in ("gems", "bonuses", "points", "purchased", "num_reserved", "reserved_blind", "nobles_claimed"):
                if a["players"][i][k] != b["players"][i][k]:
                    bad.append(f"player{i}.{k}")
        out = {"bad": bad, "legal": [i for i, x in enumerate(b["legal_mask"]) if x], "done": b["done"],
               "points": [p["points"] for p in b["players"]], "cards": [p["num_purchased"] for p in b["players"]],
               "hidden_differs": any(x[t:] != y[t:] for x, y, t in zip(a["decks"], b["decks"], b["deck_top"]))}
        if not b["done"]:
            out["same_input"] = bool(np.array_equal(view.observations[0], truth.observations[0]))
            if q.get("sims"):
                out["same_answer"] = pick(view, q["sims"], 7) == pick(truth, q["sims"], 7)
        return out
    return {"error": "unknown request"}


for line in sys.stdin:
    try:
        r = handle(json.loads(line))
    except Exception as e:  # noqa: BLE001  (the caller stops the run)
        r = {"error": f"{type(e).__name__}: {e}"}
    print(json.dumps(r), flush=True)
