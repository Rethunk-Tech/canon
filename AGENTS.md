# canon

Canonical config values and the decision behind each; see `README.md` and `INDEX.md`.

## Gate

Detection plus `.gate.toml` match CI.

Decided: `canon.toml` overlays may resolve outside the checkout (shared overlay directories); canon only reads them. Do not re-propose confining them.
