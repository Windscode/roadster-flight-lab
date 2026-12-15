// The 2.0 chassis has four mirror-mounted lift units and four equal payloads.
// x = left, y = up, z = forward. dryMass includes the payload, never the gas.
export const MOUNT_FIELDS = Object.freeze({
  liftArmX:  {value:.59, min:.40, max:.65, step:.01, unit:'m', label:'升力横臂'},
  liftArmZ:  {value:1.42, min:1.05, max:1.55, step:.01, unit:'m', label:'升力纵臂'},
  liftCantXDeg:{value:0,min:-10,max:10,step:1,unit:'°',label:'升力横倾角'},
  liftCantZDeg:{value:0,min:-10,max:10,step:1,unit:'°',label:'升力纵倾角'},
  payloadKg: {value:0, min:0, max:400, step:5, unit:'kg', label:'对称载荷总重'},
  payloadArmX:{value:.35, min:.1, max:.75, step:.01, unit:'m', label:'载荷横臂'},
  payloadArmZ:{value:.65, min:.1, max:1.65, step:.01, unit:'m', label:'载荷纵臂'}
});
export const ASSEMBLY_LIMITS=Object.freeze({
  dryMass:[1000,3500], batteryKWh:[5,250], tankLitres:[200,1800], initialPressureBar:[100,600],
  liftNozzleMax:[5000,30000], valveRiseTime:[.005,.2], attitudeResponse:[1,7]
});
export const MOUNT_DEFAULTS = Object.freeze(Object.fromEntries(
  Object.entries(MOUNT_FIELDS).map(([key, field]) => [key,field.value])
));

export function validateMounts(params) {
  for (const [key,{min,max}] of Object.entries(MOUNT_FIELDS)) {
    if (!Number.isFinite(params[key]) || params[key]<min || params[key]>max) {
      throw RangeError('Invalid mount parameter '+key);
    }
  }
  if (!(params.dryMass > params.payloadKg)) throw RangeError('Payload exceeds dry mass');
  return params;
}

// Inertia about the common centre in kg m². The effective stock radii of
// gyration are retained for the chassis and its distributed tank bank.
// Summing r² I - r rᵀ over the mirrored masses cancels all products of inertia.
export function assemblyInertia(totalMass, {payloadKg:m,payloadArmX:x,payloadArmZ:z}) {
  const base = totalMass - m;
  return {
    x: base*1.59 + m*z*z,
    y: base*1.88 + m*(x*x + z*z),
    z: base*.43 + m*x*x
  };
}

// Projected outward thrust angles in the local XY and ZY planes. The
// exhaust points along the opposite direction. A zero angle is exactly
// vertical, including after moving from a canted assembly to a standard one.
export function liftAxis({liftCantXDeg=0,liftCantZDeg=0}={}){
  const x=Math.tan(liftCantXDeg*Math.PI/180),z=Math.tan(liftCantZDeg*Math.PI/180);
  const y=1/Math.hypot(1,x,z);
  return {x:x*y,y,z:z*y};
}

// Build an independent geometry for validation, including r × F. Do not
// update r without recomputing the corresponding actuator column.
export function assemblyNozzles(sim, params) {
  const d=liftAxis(params);
  return sim._nozzles.map(n => {
    if (n.kind !== 'lift') return n;
    const r = n.position.clone();
    r.x = Math.sign(r.x)*params.liftArmX;
    r.z = Math.sign(r.z)*params.liftArmZ;
    const dir=n.direction.clone();
    dir.set(d.x?Math.sign(r.x)*d.x:0,d.y,d.z?Math.sign(r.z)*d.z:0);
    return sim._nozzle(n.id,r,dir,n.kind);
  });
}
