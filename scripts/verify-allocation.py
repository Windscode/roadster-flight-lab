"""Cross-check the simulation's deterministic allocation sweep with SciPy.

Run at repository root. Node produces force columns and measured results.
This reference uses independently implemented eigensolvers, linear programs
and bounded least squares. It does not validate the airframe geometry itself.
"""
import json
from subprocess import run

import numpy as np
import scipy
from scipy.optimize import linprog, lsq_linear


def compare(row):
    model, cap = row["a"], np.array(row["caps"])
    trim, columns = model["trim"], np.array(row["columns"]).T
    scaled = columns * cap
    scale = 1e5 / np.maximum(1e-6, np.abs(scaled).max(axis=1))

    def support(axis, sign, weight):
        rhs = scale * [0, weight, 0, 0, 0, 0]
        solution = linprog(
            -sign * scaled[axis],
            A_eq=np.delete(scale[:, None] * scaled, axis, axis=0),
            b_eq=np.delete(rhs, axis), bounds=(0, 1), method="highs")
        if not solution.success:
            raise ValueError(("Support", row["i"], axis, solution.message))
        return -solution.fun - (sign * weight if axis == 1 else 0)

    moments = np.linalg.eigvalsh(model["inertia"])
    e = max(abs(moments - model["principalMoments"]))
    h = abs(support(1, 1, 0) - trim["maxSupportN"])
    m = 0.
    if trim["reserve"]:
        m = max(abs(support(k, s, model["weightN"]) - trim["reserve"][name][k])
                for k in range(6) for s, name in [(1, "positive"), (-1, "negative")])
    used = cap > 0
    delta = 0.
    if used.any():
        weights = np.diag([1, 1, 1, 2, 2, 2])
        B = np.vstack([weights @ columns[:, used], 1e-3 * np.eye(used.sum())])
        y = np.r_[weights @ row["z"], -np.ones(used.sum())]
        solution = lsq_linear(B, y, bounds=(0, cap[used]),
                              method="bvls", tol=1e-14, max_iter=400)
        if not solution.success:
            raise ValueError(("Allocation", row["i"], solution.message))
        given = np.array(row["dynamic"]["forces"])[used]
        delta = abs(np.linalg.norm(B @ given - y) - np.linalg.norm(solution.fun))
    return [e, h, m, delta]


def verify():
    data = run(["node", "tests/airframe.test.mjs", "--oracle"],
               capture_output=True, encoding="utf-8", check=True)
    rows = [json.loads(line) for line in data.stdout.splitlines()]
    if [row["i"] for row in rows] != list(range(1200)):
        raise ValueError("Incomplete allocation sweep")
    table = np.array([compare(row) for row in rows])
    names = ["principalKgM2", "supportN", "reserveNOrNm", "weightedNormN"]
    maxima = table.max(axis=0)
    if not np.isfinite(maxima).all() or np.any(maxima > [1e-7, 1e-3, 1e-3, 1e-7]):
        raise ValueError(("Allocation disagreement", maxima))
    result = dict(cases=len(rows), reserveCases=sum(bool(r["a"]["trim"]["reserve"]) for r in rows),
                  numpy=np.__version__, scipy=scipy.__version__, maximum=dict(zip(names, maxima.tolist())),
                  caseAtMaximum=dict(zip(names, table.argmax(axis=0).tolist())))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    verify()
