"""Writes splendor-puffer's network as plain numbers for tools/expert-player.c. Runs on GitHub Actions only, see
.github/workflows/expert-build.yml.
     python tests/expert-net.py <splendor-puffer folder> <out folder>     -> net.bin (32-bit floats) and net_dims.h"""
import json
import sys
from pathlib import Path

ROOT, OUT = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402
from env.splendor_env import OBS_DIM, SplendorEnv  # noqa: E402
from eval import load_wrapped_policy  # noqa: E402

file = ROOT / "checkpoints" / "r4_official_g10.pt"
payload = torch.load(file, map_location="cpu", weights_only=True)
source = (payload.get("policy_source") or "") if "state_dict" in payload else ""
assert source.strip() == (ROOT / "policy_exit_big.py").read_text(encoding="utf-8").strip(), "the network's own code is not policy_exit_big.py"
net = load_wrapped_policy(file, obs_dim=OBS_DIM)[0].policy
assert type(net).__name__ == "EntityAttentionSplendorPolicy"

order = [net.card_encoder[0], net.card_encoder[1], net.card_encoder[3], net.card_encoder[4]]
for b in net.card_attn_blocks:
    order += [b.ln1, b.qkv, b.proj, b.ln2, b.ffn[0], b.ffn[2]]
order += [net.card_pool_attn, net.noble_encoder[0], net.noble_encoder[1], net.global_in_proj[0], net.global_in_proj[1]]
for b in net.global_blocks:
    order += [b.ln, b.net[0], b.net[2]]
order += [net.global_out_ln, net.gem_util_head, net.take_head, net.tail_head, net.g_to_buy, net.buy_card_head, net.g_to_res,
          net.res_card_head, net.g_to_noble, net.noble_pick_head, net.pay_gold_sub_head, net.pay_gold_confirm_head, net.value_head[0], net.value_head[2]]

parts = []
for layer in order:  # a matrix goes input by input
    w = layer.weight.detach()
    parts += [(w.t() if w.dim() == 2 else w).reshape(-1).numpy(), layer.bias.detach().reshape(-1).numpy()]
flat = np.concatenate(parts).astype("<f4")
assert flat.size == sum(p.numel() for p in net.parameters()), "a layer is missing"
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "net.bin").write_bytes(flat.tobytes())

# positions of whole games it plays against itself, with its own answers: tests/expert-positions.mjs compares ours
env = SplendorEnv(num_envs=1, opponent="external", auto_reset=False, log_interval=0)
wrapped = load_wrapped_policy(file, obs_dim=OBS_DIM)[0]
looks = []
with torch.no_grad():
    for deal in range(6):
        env.reset_deals([deal + 1], [0])
        while not env.get_state()["done"]:
            o = torch.as_tensor(env.observations.copy())
            logits, value = wrapped.forward_eval(o)
            looks.append({"o": o[0].tolist(), "p": torch.softmax(logits, dim=-1)[0].tolist(), "v": float(value.reshape(-1)[0])})
            env.step(logits.argmax(dim=-1).numpy().astype(np.int32))
(OUT / "looks.json").write_text(json.dumps(looks))
(OUT / "net_dims.h").write_text("".join(f"#define {k} {v}\n" for k, v in {
    "NH": net.hidden_size, "ND": net.card_dim, "NN": net.noble_dim, "NHEAD": net.card_attn_blocks[0].num_heads,
    "NATT": len(net.card_attn_blocks), "NRES": len(net.global_blocks), "NW": flat.size}.items()))
print((OUT / "net_dims.h").read_text(), flat.size * 4, "bytes")
