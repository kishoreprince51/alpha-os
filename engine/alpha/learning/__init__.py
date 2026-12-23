"""Self-learning research kernel for Project Alpha.

Layer B/C/D of the Trade Learning Intelligence upgrade:

  dataset.py      point-in-time, leak-checked dataset construction
  models.py       chronological walk-forward training + evaluation
  registry.py     champion/challenger promotion gates, drift, rollback rules
  experiments.py  single-variable scientific experiments on trade history

Everything here is deterministic given (rows, config, seed). No module in this
package may read the live database, touch a broker or enable live trading: the
kernel is stateless compute, exactly like the rest of engine/alpha.
"""
from . import dataset, experiments, models, registry  # noqa: F401

__all__ = ["dataset", "models", "registry", "experiments"]
