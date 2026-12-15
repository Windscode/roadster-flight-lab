"""Independent numerical cross-check of the ideal sampled-axis model.

Run from repository root with Python 3, NumPy and Node 22+. No runtime
dependencies on Python. The plant is discretized here by exponentiating
the augmented continuous system; graph derivatives use the runtime's own
bounded controller with central perturbations around the requested hover.
"""
import json
import subprocess

import numpy as np

SOURCE = r"""
import {parseFormula} from './dist/control-expression.js';
import {hoverMatrix,testRadius,radiusInterval,LAGS_MS,RATES} from './dist/hover-linear.js';
import {BoundedHeightController} from './dist/bounded-height-controller.js';
let s=86037;
const rand=()=>((s=(Math.imul(s,1664525)+1013904223)>>>0)/4294967296);
const out=[];
for(let j=0;j<40;j++){
  const k=(rand()-.05)*48,d=(rand()-.05)*11,i=rand()*6,t=.01+.15*rand();
  const laws=[`${k}*e - ${d}*v`,
    `${k}*e + ${i}*integrate(e, 2, 2) - ${d}*filter(v, ${t}, 1)`,
    `${k}*filter(e, .2, 0) - ${d}*filter(v, ${t}, 2) + ${i}*integrate(filter(e, .05, 1), 2, 3)`,
    `${k}*(r-h) - (${d}*v)/(1+v*v) + clamp((h-r)*(h+2), -1, 2)`];
  const law=laws[j%laws.length];
  for(const controlHz of RATES){
    const graph=parseFormula(law),algo={...graph.algorithm,controlHz},slots=graph.stateSlots;
    for(const lagMs of LAGS_MS)for(const delaySteps of [0,[1,3,6,9,12][j%5]]){
      const F=hoverMatrix(algo,{lagMs,delaySteps}),n=F.length-Math.ceil(delaySteps/(120/controlHz));
      function probe(axis,delta){
        const ctrl=new BoundedHeightController(algo);
        const h=axis===0?delta:0,v=axis===1?delta:0;
        if(axis<n&&axis>=n-slots.length)ctrl.states[slots[axis-(n-slots.length)]]=delta;
        const r=ctrl.tick({height:2.5+h,error:-h,targetHeight:2.5,verticalSpeed:v,time:0},0);
        if(!r.active||r.saturated)throw Error('invalid differential probe');
        return [r.output,...slots.map(slot=>r.stateAfter.states[slot])];
      }
      const derivatives=F.map((_,i)=>{
        const right=probe(i,1e-6),left=probe(i,-1e-6);
        return right.map((v,k)=>(v-left[k])/2e-6);
      });
      out.push({law,controlHz,lagMs,delaySteps,F,derivatives,stable:testRadius(F),interval:radiusInterval(F)});
    }
  }
}
console.log(JSON.stringify(out));
"""

def plant(seconds, lag):
    """Matrix exponential by a scaled series and squaring, including held u."""
    size = 3 if lag else 2
    M = np.zeros((size + 1, size + 1))
    M[0, 1], M[1, 2] = 1., 1.
    if lag:
        M[2, 2], M[2, 3] = -1000 / lag, 1000 / lag
    M *= seconds / 32
    value = term = np.eye(size + 1)
    for k in range(1, 28):
        term = term @ M / k
        value = value + term
    for _ in range(5):
        value = value @ value
    return value[:size, :size], value[:size, size]

def verify():
    result = subprocess.run(['node', '--input-type=module', '-e', SOURCE],
                            capture_output=True, encoding='utf-8', check=True)
    cases = json.loads(result.stdout)
    stable = borderline = unresolved = 0
    worst = width = 0.
    for case in cases:
        F = np.array(case['F'])
        hz, lag = case['controlHz'], case['lagMs']
        # Independent cascade of up to two exact state transitions. Track
        # the held-command queue by shifting the corresponding basis rows.
        q, ticks = divmod(case['delaySteps'], 120 // hz)
        dt1, dt2 = ticks / 120, 1 / hz - ticks / 120
        A, B = plant(dt1, lag)
        C, D = plant(dt2, lag)
        gradients = np.array(case['derivatives']).T
        n, memory = len(B), len(B) + len(gradients) - 1
        independent = np.zeros_like(F)
        past = np.vstack([gradients[0], np.eye(len(F))[memory:]])
        initial = np.eye(len(F))[:n]
        midway = A @ initial + np.outer(B, past[-1])
        independent[:n] = C @ midway + np.outer(D, past[q])
        independent[n:memory] = gradients[1:]
        independent[memory:] = past[:-1]
        error = np.max(np.abs(F - independent))
        worst = max(worst, float(error))
        if error > 2e-8:
            raise ValueError(('Jacobian mismatch', case))
        rho = np.max(np.abs(np.linalg.eigvals(independent)))
        if abs(rho - 1.) < 1e-7:
            borderline += 1
        elif case['stable'] is None:
            unresolved += 1
        elif bool(rho < 1.) != case['stable']:
            raise ValueError(('Stability mismatch', rho, case))
        elif case['stable']:
            stable += 1
        band = case['interval']
        if not band or not band['lo']-1e-7 <= rho <= band['hi']+1e-7:
            raise ValueError(('Radius mismatch', rho, case))
        width = max(width, band['hi'] - band['lo'])
    report = dict(numpy=np.__version__, cases=len(cases), stable=stable, borderline=borderline,
                  unresolved=unresolved, peakMatrixError=worst, widestInterval=width)
    print(json.dumps(report, indent=2))
    if len(cases) != 2880 or unresolved or width > .001:
        raise ValueError('Indeterminate cases require review')

if __name__ == '__main__':
    verify()
