"""Writes splendor-puffer's network as an ONNX file, with real positions and its answers, for tests/puffer-page.mjs.
Experiment only, runs on GitHub Actions: see docs/puffer-plan.md.
     python tests/puffer-export.py <splendor-puffer folder> <out folder>
Also times the search without the network, to see how much of a try is not the network."""
import json
import sys
import time
from pathlib import Path

ROOT, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402

torch.set_num_threads(1)
from env.splendor_env import NUM_ACTIONS, OBS_DIM, SplendorEnv  # noqa: E402
from eval import load_wrapped_policy  # noqa: E402
from neural_puct import NeuralPUCTAgent  # noqa: E402

OUT.mkdir(parents=True, exist_ok=True)
policy, _ = load_wrapped_policy(ROOT / "checkpoints" / "r4_official_g10.pt", obs_dim=OBS_DIM)


class Net(torch.nn.Module):
    """Chances of each move and the value, as the search uses them."""

    def __init__(self, inner):
        super().__init__()
        self.inner = inner

    def forward(self, obs):
        logits, value = self.inner(obs, None)
        masked = logits.masked_fill(obs[:, -NUM_ACTIONS:] < 0.5, -1e9)
        return torch.softmax(masked, dim=-1), value.reshape(-1)


net = Net(policy.policy).eval()
env = SplendorEnv(num_envs=1, opponent="external", auto_reset=False, log_interval=0)
seen = []
for deal in range(6):  # six whole games the network plays against itself
    env.reset_deals([deal + 1], [0])
    while not env.get_state()["done"]:
        seen.append(env.observations[0].copy())
        env.step(policy.act_greedy(torch.as_tensor(env.observations)).numpy().astype(np.int32))
seen = np.stack(seen[:: max(1, len(seen) // 200)][:200]).astype(np.float32)
with torch.no_grad():
    rows = [net(torch.as_tensor(o[None])) for o in seen]
torch.onnx.export(net, (torch.as_tensor(seen[:1]),), str(OUT / "net.onnx"), input_names=["obs"], output_names=["p", "v"], opset_version=17, dynamo=False)
(OUT / "positions.json").write_text(json.dumps({"obs": seen.tolist(), "p": [r[0][0].tolist() for r in rows], "v": [float(r[1][0]) for r in rows]}))

t0 = time.perf_counter()
with torch.no_grad():
    for o in seen:
        net(torch.as_tensor(o[None]))
one = (time.perf_counter() - t0) / len(seen) * 1000


class Nothing:  # a network that costs nothing
    def to(self, _):
        return self

    def eval(self):
        return self

    def forward_eval(self, obs):
        return torch.zeros(obs.shape[0], NUM_ACTIONS), torch.zeros(obs.shape[0], 1)


agent = NeuralPUCTAgent(Nothing(), num_envs=1, max_sims=1024)
env.reset_deals([1], [0])
t0 = time.perf_counter()
for i in range(20):
    agent.select_actions(env, np.ones(1, dtype=bool), 1024, np.array([i], dtype=np.uint64))
print(f"Python, one process: network {one:.2f} ms a look; the rest of a try {(time.perf_counter() - t0) / 20 / 1024 * 1000:.3f} ms, most of it Python")
