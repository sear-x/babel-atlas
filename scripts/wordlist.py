"""Export the top English words from wordfreq (CC BY-SA 4.0) to data/wordlist.txt.

Run with: python scripts/wordlist.py
"""
import re
import sys
from pathlib import Path

from wordfreq import top_n_list

N = 50000  # Phase 3 item 10: was 30,000
out = Path(sys.argv[1] if len(sys.argv) > 1 else "data/wordlist.txt")
ok = re.compile(r"^[a-z][a-z'\-]*[a-z]$|^[ai]$")
words = []
seen = set()
for w in top_n_list("en", N + 6000):
    w = w.lower().replace("’", "'")
    if not ok.match(w) or w in seen:
        continue
    seen.add(w)
    words.append(w)
    if len(words) >= N:
        break
# Phase 3 item 10: everyday words that frequency lists rank low (data/wordlist-extra.txt) are added at the end
extra = Path("data/wordlist-extra.txt")
if extra.exists():
    for line in extra.read_text(encoding="utf-8").splitlines():
        w = line.strip().lower()
        if w and not w.startswith("#") and w not in seen and ok.match(w):
            seen.add(w)
            words.append(w)
with open(out, "w", encoding="utf-8", newline="\n") as f:
    f.write("\n".join(words) + "\n")
print(f"wrote {len(words)} words to {out}")
