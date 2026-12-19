"""Local experiment. Input rows: title, news (bool or null), current (bool), group."""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.sparse import hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from sklearn.model_selection import StratifiedGroupKFold
from sklearn.naive_bayes import MultinomialNB

root = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1]) if len(sys.argv) > 1 else root / ".debug-fixtures/news-review.json"
rows = json.loads(source.read_text(encoding="utf-8"))
# Share the actual extension rules. Keep titles off the command line.
js = """
import {titleSignals, inferIntent} from './modules/classifier/intent.ts';
import {readFileSync} from 'node:fs';
const rows = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(rows.map(({title}) => [
  Object.values(titleSignals(title)).map(Number), inferIntent(title)
])));
"""
signals = json.loads(subprocess.check_output(
    ["node", "--experimental-strip-types", "--input-type=module", "-e", js],
    input=json.dumps(rows).encode(), cwd=root))
ids = [i for i, row in enumerate(rows) if row["news"] is not None]
y = np.array([int(rows[i]["news"]) for i in ids])
current = np.array([int(rows[i]["current"]) for i in ids])
titles = np.array([rows[i]["title"] for i in ids])
groups = np.array([rows[i]["group"] for i in ids])
features = np.array([signals[i][0] for i in ids])
preview = np.array([{"news": 1, "notice": 0, "unknown": int(rows[i]["current"])}[signals[i][1]] for i in ids])
print("Reviewed", len(ids), "excluded", len(rows)-len(ids), "groups", len(set(groups)))
results = {"browser": current, "preview": preview}
folds = StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42)
for train, test in folds.split(titles, y, groups):
    assert set(groups[train]).isdisjoint(groups[test])
    vec = TfidfVectorizer(analyzer="char", ngram_range=(2, 3), sublinear_tf=True)
    x_train = vec.fit_transform(titles[train])
    x_test = vec.transform(titles[test])
    for augmented in (False, True):
        a, b = x_train, x_test
        if augmented:
            a, b = hstack([a, features[train]]), hstack([b, features[test]])
        for name, model in [("NB", MultinomialNB(alpha=0.35)), ("LR", LogisticRegression(C=3, max_iter=500))]:
            key = name + (" + signals" if augmented else "")
            results.setdefault(key, np.zeros_like(y))[test] = model.fit(a, y[train]).predict(b)
def report(name, y, pred, ids):
    tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
    scores = precision_recall_fscore_support(y, pred, average="binary", zero_division=0)[:3]
    print(name, "TN FP FN TP", tn, fp, fn, tp, "P R F1", *(round(v, 4) for v in scores))
    if name in ("preview", "rules", "LR + signals"):
        print("Review row IDs", [ids[j] for j in np.flatnonzero(pred != y)])

for name, pred in results.items():
    report(name, y, pred, ids)

holdout = Path(sys.argv[2]) if len(sys.argv) > 2 else source.with_name("news-holdout.json")
if holdout.exists():
    rows2 = json.loads(holdout.read_text(encoding="utf-8"))
    indices = [i for i, row in enumerate(rows2) if row["news"] is not None]
    test_titles = [rows2[i]["title"] for i in indices]
    assert set(test_titles).isdisjoint(titles)
    actual = np.array([int(rows2[i]["news"]) for i in indices])
    signals2 = json.loads(subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", js],
        input=json.dumps(rows2).encode(), cwd=root))
    test_features = np.array([signals2[i][0] for i in indices])
    print("Independent titles", len(indices), "excluded", len(rows2)-len(indices))
    report("rules", actual, np.array([int(signals2[i][1] == "news") for i in indices]), indices)
    x_train = vec.fit_transform(titles)
    x_test = vec.transform(test_titles)
    for name, model in [("NB", MultinomialNB(alpha=0.35)), ("LR", LogisticRegression(C=3, max_iter=500))]:
        report(name, actual, model.fit(x_train, y).predict(x_test), indices)
        pred = model.fit(hstack([x_train, features]), y).predict(hstack([x_test, test_features]))
        report(name + " + signals", actual, pred, indices)
