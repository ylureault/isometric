// Les matières. Chaque sommet porte sa couleur et sa finition (rugosité, métal) :
// bois, tissu, métal et peau vivent dans le même maillage et le même matériau.

import * as THREE from '../../vendor/three/three.module.min.js';

const uniforms = { rim: { value: new THREE.Color('#ffffff') }, rimK: { value: 0.3 } };

function finished(m, rim) {
  m.onBeforeCompile = (s) => {
    s.uniforms.rim = uniforms.rim; s.uniforms.rimK = uniforms.rimK;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 fin; varying vec2 vFin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFin = fin;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFin; uniform vec3 rim; uniform float rimK;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFin.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(0., vFin.y);')
      .replace('#include <opaque_fragment>', 'if (vFin.y < -.5) outgoingLight = vColor.rgb * 1.15;\n#include <opaque_fragment>');
    // Liseré de lumière : les personnages se détachent toujours du décor.
    if (rim) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float rimF = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.2) * (.35 + .65 * saturate(normal.y * .5 + .6)); outgoingLight += rim * rimF * rimK;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'fin' + (rim ? 'rim' : '');
  return m;
}
// low : même couleurs, sans reflets, pour les machines modestes.
export function solid(o, low, rim) {
  o = Object.assign({ vertexColors: true }, o);
  return low ? new THREE.MeshLambertMaterial(o) : finished(new THREE.MeshStandardMaterial(Object.assign({ envMapIntensity: 1 }, o)), rim);
}
export function setRim(theme) { uniforms.rim.value.set(theme.rim || theme.sky[0]); uniforms.rimK.value = theme.rimK || 0.3; }

// Un studio photo miniature, aux couleurs du thème : c'est lui qui se reflète partout.
export function studio(renderer, theme) {
  const sc = new THREE.Scene(), ball = new THREE.SphereGeometry(10, 32, 20), c = [], p = ball.attributes.position;
  const top = new THREE.Color(theme.fill), mid = new THREE.Color(theme.sky[1]), low = new THREE.Color(theme.ground), q = new THREE.Color();
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 10; if (y > 0) q.copy(mid).lerp(top, Math.pow(y, 0.6)); else q.copy(mid).lerp(low, Math.min(1, -y * 2.6)); q.multiplyScalar(theme.envI || 1); c.push(q.r, q.g, q.b); }
  ball.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  sc.add(new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = (w, h, x, y, z, color, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
  const k = theme.envLamp || 5;
  lamp(5, 2.6, -6, 6.5, 2.5, theme.sun, k); lamp(2, 5, -7.5, 2.5, -4, '#ffffff', k * 0.5); lamp(6, 1.4, 5, 7, -5, theme.sky[0], k * 0.6);
  const gen = new THREE.PMREMGenerator(renderer), rt = gen.fromScene(sc, 0.035, 0.1, 40);
  gen.dispose(); sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt;
}

// Le verre : presque rien de face, brillant de biais, avec un reflet qui glisse quand on bouge.
export function glass() {
  return new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color('#e8f6ff') }, k: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vN, vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 tint; uniform float k; varying vec3 vN, vW;
      float band(float s, float a, float b){ return smoothstep(a, a + .015, s) * (1. - smoothstep(b - .015, b, s)); }
      void main(){
        vec3 v = normalize(cameraPosition - vW); float f = pow(1. - abs(dot(normalize(vN), v)), 2.2);
        float s = fract((vW.x - vW.z) * .22 + (vW.x + vW.z) * .22 - vW.y * .2 + (cameraPosition.x - cameraPosition.z) * .035);
        float shine = band(s, .1, .27) * .8 + band(s, .31, .35) * .6;
        gl_FragColor = vec4(tint, (.075 + .2 * f + shine * .085 + .05 * smoothstep(1.2, 2., vW.y)) * k);
        #include <colorspace_fragment>
      }`,
  });
}
