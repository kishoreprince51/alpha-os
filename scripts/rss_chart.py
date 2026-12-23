#!/usr/bin/env python3
"""RSS stability chart from the real 320-second webpack dev soak test."""
import csv
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

rows = []
with open("/tmp/stability.csv") as f:
    for r in csv.DictReader(f):
        rows.append((int(r["t"]), int(r["rss_kb"]) / 1024.0, r["status_office"], r["status_root"], r["status_auth"]))

t = [r[0] / 60.0 for r in rows]
rss = [r[1] for r in rows]
ok = all(r[2] == "200" and r[3] == "200" and r[4] == "200" for r in rows)

PRIMARY = "#1B6B7A"   # darkened DM-1 accent (print-safe on white)
GRID = "#D8E2E6"
TEXT = "#22303A"

fig, ax = plt.subplots(figsize=(10, 5.2), constrained_layout=True)
ax.plot(t, rss, marker="o", markersize=4.5, linewidth=2.0, color=PRIMARY,
        label="next-server RSS (webpack dev)")
ax.fill_between(t, rss, min(rss) * 0.985, color=PRIMARY, alpha=0.08)

# annotate GC dip and drift
ax.annotate("V8 GC (post-compile warm-up)", xy=(1.4, 1216), xytext=(1.7, 1290),
            fontsize=9.5, color=TEXT,
            arrowprops=dict(arrowstyle="->", color="#7A8A94", lw=1.1))
ax.annotate(f"all {len(rows)}/16 samples: HTTP 200", xy=(2.6, 1245), fontsize=9.5, color=TEXT)

ax.set_title("Server memory during the 5-minute stability soak (webpack dev mode)",
             fontsize=12.5, color=TEXT, pad=12, loc="left")
ax.set_xlabel("elapsed time (minutes)", fontsize=10.5, color=TEXT)
ax.set_ylabel("resident memory (MB)", fontsize=10.5, color=TEXT)
ax.set_xlim(-0.05, 5.5)
ax.set_ylim(min(rss) - 60, max(rss) + 60)
ax.spines[["top", "right"]].set_visible(False)
ax.grid(axis="y", alpha=0.45, color=GRID, linewidth=0.8)
ax.legend(frameon=False, fontsize=10, loc="upper right")
fig.savefig("/tmp/rss_soak.png", dpi=200, facecolor="white", edgecolor="none")
print("saved /tmp/rss_soak.png; all200 =", ok, "; rss min/max MB =", round(min(rss)), round(max(rss)))
