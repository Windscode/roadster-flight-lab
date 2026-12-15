// Light beyond the finite harbor. The skydome and exterior water evaluate
// the same radiance along each ray. No additional geometry or depth passes.
// The apparent dip is a visual approximation for an observer at height h on
// a sphere of radius 6371 km. The drivable city stays in its local frame.
export const marineHaze=`
  vec3 seaLight(vec3 sun,float night) {
    return normalize(mix(sun,vec3(-.31,.335,.901),night));
  }
  vec3 seaRim(vec3 ray,vec3 light,float night,float dusk,float rain) {
    float mu=clamp(dot(ray.xz,light.xz),.0,1.);
    float forward=pow(mu,7.);
    vec3 day=mix(vec3(.92,1.16,1.36),vec3(.74,.86,.98),rain);
    day+=vec3(.42,.25,.12)*forward*(1.-rain*.72);
    vec3 afterglow=mix(vec3(.56,.236,.215),vec3(2.53,.71,.17),pow(mu,3.));
    afterglow=mix(afterglow,vec3(.51,.335,.351)+vec3(.72,.21,.078)*forward,rain);
    vec3 evening=vec3(.075,.083,.167)+vec3(.011,.026,.044)*forward;
    return mix(mix(day,afterglow,dusk),evening,night);
  }
  vec3 offshore(vec3 ray,vec3 light,float night,float dusk,float rain,sampler2D noise,float t) {
    vec3 rim=seaRim(ray,light,night,dusk,rain);
    float h=max(.0,cameraPosition.y+5.);
    float dip=sqrt(3.1392e-7*h);
    float depression=max(.0,-ray.y);
    float lengthM=h/max(.0001,depression);
    float travel=exp(-lengthM*(.00057+.00038*rain));
    float weight=smoothstep(dip,dip+.0025+.0019*rain,depression)*travel;
    vec3 sea=mix(vec3(.023,.089,.122),vec3(.0018,.0051,.014),night);
    sea=mix(sea,vec3(.064,.058,.103),dusk);
    vec3 reflected=vec3(ray.x,depression,ray.z);
    float incidence=clamp(dot(reflected,light),.0,1.);
    if(incidence>.94&&weight>.002){
      // A low, broken path of reflected light, anchored in metres. Choose
      // an explicit mip as the projected footprint grows near the horizon.
      vec2 world=cameraPosition.xz+ray.xz*lengthM;
      float lod=clamp(.35+lengthM*.00088,.0,6.);
      float rippleBand=textureLod(noise,world*vec2(.0019,.0054)+t*vec2(-.00031,.00072),lod).a;
      float glitter=smoothstep(.26,.83,rippleBand);
      vec3 lightColor=mix(vec3(1.72,1.31,.94),vec3(.11,.23,.44),night);
      lightColor=mix(lightColor,vec3(2.15,.63,.086),dusk);
      sea+=lightColor*(.16+1.24*glitter)*pow(incidence,159.)*(1.-.91*rain);
    }
    return mix(rim,sea,weight);
  }
`;

// Blend before the 2320 m water quad or the main camera's 2300 m far plane
// can clip it. The surrounding pools keep their own surface and reflections.
export const oceanFade=`
  if(hWorld.y< -4.&&hDistance>720.){
    vec3 horizon=offshore(-hV,seaLight(harborSun,harborNight),harborNight,
      harborDusk,harborRain,harborGrain,harborTime);
    #ifdef TONE_MAPPING
      horizon=toneMapping(horizon);
    #endif
    gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(horizon,1.)).rgb,
      smoothstep(720.,1420.,hDistance));
  }
`;
