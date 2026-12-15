// Schematic traced from the 02 mesh in its nominal pose. SVG units are
// centimetres in the body frame, x = -100 X, y = -100 Z. No WebGL import:
// the design panel must work on systems without a graphics context.
// The glass boundaries follow glassPoint() and the tyre rectangles show
// the 265 × 740 mm straight-ahead footprint in plan, not the swept volume.
const half=`
  <path fill="#182b3c" d="M92-51l12 3v-7l-12 1M98-45Q110-43 116.5-49Q116-59 104-60Q97-58 98-45Z"/>
  <path fill="#172b3c" d="M0-237.8 C24-237.8 49-231.5 64-227 C83-221 83-206 97-198 Q102-195 103-186 C106-147 106-133 100-84 C93-26 93 20 99 72 C104 106 111 135 106 173 Q104 199 99 204 Q91 211 81 220 Q66 229 52 232.6 Q21 234.6 0 234.6"/>
  <path fill="none" d="M0-218.5Q22-218.5 49-211L60-87 M88-82Q82-7 89 83 M60 161L56 215"/>
  <path fill="#30495b" d="M43-219.2C69-207 85-198 96.8-179.7C72-190 55-199 43-219.2Z"/>
  <path fill="#0e1a27" d="M95 10Q87 60 82 74L98 86Z"/>
  <g fill="#0b131b">
    ${[-142,142].map(y=>`<g transform="translate(89 ${y})">
      <rect x="-13.25" y="-37" width="26.5" height="74" rx="7"/>
      <path d="M-8 0H8M-7-30V-18M7-30V-18M-7 18V30M7 18V30"/>
    </g>`).join('')}
  </g>`;

const plan=`<g pointer-events="none" fill="#10202e" stroke="#6c8ca5" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round">
  ${half}<g transform="scale(-1 1)">${half}</g>
  <path d="M-80.1-74.7Q0-128.3 80.1-74.7C74-16 76 74 86.8 139Q0 209-86.8 139C-76 74-74-16-80.1-74.7Z"/>
  <path fill="#172b3c" d="M-60.9 26.8Q0-17.2 60.9 26.8Q59 56 65.3 88Q0 81-65.3 88Q-59 56-60.9 26.8Z"/>
  <path fill="none" d="M-80.1-74.7Q-70-38-60.9 26.8M80.1-74.7Q70-38 60.9 26.8M-65.3 88L-86.8 139M65.3 88L86.8 139"/>
  <path d="M-82 200Q0 188 82 200V218Q0 222-82 218Z"/>
</g>`;

export function roadsterSilhouette(){return plan;}
