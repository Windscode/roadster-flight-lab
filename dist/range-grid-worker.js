import {gridPlan,solvePoint} from './range-grid.js';

self.onmessage=({data})=>{
  try{
    const plan=gridPlan(data.plan),count=plan.size**2;
    const order=data.order;
    if(!Array.isArray(order)||order.length>count||new Set(order).size!==order.length)throw RangeError('Order');
    for(const i of order)self.postMessage({point:solvePoint(plan,i)});
    self.postMessage({done:true});
  }catch(error){self.postMessage({error:error.message});}
};
