"""Small stand-in for PufferLib 3.0.0, for the splendor-puffer experiment only (docs/puffer-plan.md).

The real package needs a long build and dozens of training libraries. Playing needs only three things: an environment
class that owns its number buffers (here), `layer_init` (pytorch.py) and one C header (taken from the real package by
the workflow)."""
import numpy as np


class PufferEnv:
    def __init__(self, buf=None):
        if buf is not None:
            raise ValueError("shared buffers are not supported here")
        n = self.num_agents
        self.observations = np.zeros((n, *self.single_observation_space.shape), dtype=self.single_observation_space.dtype)
        self.actions = np.zeros((n, *self.single_action_space.shape), dtype=np.int32)
        self.rewards = np.zeros(n, dtype=np.float32)
        self.terminals = np.zeros(n, dtype=bool)
        self.truncations = np.zeros(n, dtype=bool)
        self.masks = np.ones(n, dtype=bool)
