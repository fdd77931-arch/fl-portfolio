import * as THREE from 'three';
import {enhanceMaterial, createCoastalDepth} from './coastal-material.js';
import {createTidalFishMotion} from './tidal-habitat.js';

// One opaque, genuinely volumetric mesh per fish, including fins and eyes.
// Thin fins use the same underwater lighting and depth path as the body.
// There are no image planes, glow outlines, or screen-space fish shadows.
export function createFishGeometry() {
  const positions = [], colors = [], finWeights = [], indices = [];
  const add = (p, color, finWeight = 0) => { const i = positions.length / 3; positions.push(...p); colors.push(...color); finWeights.push(finWeight); return i; };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const dorsal = [.24, .38, .45], silver = [.67, .77, .80], belly = [.76, .81, .77];
  const profile = [
    [-.29, .018, .024], [-.25, .023, .036], [-.20, .033, .058],
    [-.13, .049, .087], [-.045, .064, .113], [.045, .074, .128],
    [.13, .074, .124], [.21, .064, .108], [.28, .052, .084],
    [.34, .039, .061], [.39, .030, .043], [.435, .019, .029], [.46, .009, .016], [.475, .002, .004],
  ];
  // Resample the anatomical profile so glancing light does not reveal the
  // original longitudinal polygon bands. The outer dimensions stay the same.
  const outline = new THREE.CatmullRomCurve3(profile.map(p => new THREE.Vector3(...p)), false, 'centripetal');
  const rings = outline.getPoints(46).map(p => [p.x, Math.max(.002, p.y), Math.max(.004, p.z)]);
  const sides = 32;
  for (const [x, width, height] of rings) {
    for (let j = 0; j <= sides; j++) {
      const angle = j / sides * Math.PI * 2, up = Math.sin(angle);
      let color = up > 0 ? mix(silver, dorsal, Math.pow(up, 1.35)) : mix(silver, belly, -up);
      // A restrained pearly shoulder catches grazing light; the dorsal line
      // remains blue-grey and the underside is a warm silver.
      const shoulder = Math.exp(-Math.pow((up - .22) / .16, 2)) * .045;
      color = color.map((v, k) => Math.min(.95, v + shoulder * (k === 2 ? 1 : .7)));
      add([x, up * height * .95, Math.cos(angle) * width * 1.35], color);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < sides; j++) {
    const a = i * (sides + 1) + j, b = (i + 1) * (sides + 1) + j;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // Close both body ends so refraction/depth renders never see an open shell.
  for (const [ring, sign] of [[0, -1], [rings.length - 1, 1]]) {
    const center = add([rings[ring][0], 0, 0], silver);
    for (let j = 0; j < sides; j++) {
      const a = ring * (sides + 1) + j;
      indices.push(center, sign < 0 ? a + 1 : a, sign < 0 ? a : a + 1);
    }
  }

  function fin(points, center, color = [.37, .50, .54]) {
    const root = add(center, mix(color, silver, .25), 1);
    // Fine radial tonal divisions soften the solid paper-cut appearance of
    // an opaque fin without breaking its underwater depth/shadow silhouette.
    const rim = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      for (let j = 0; j < 3; j++) {
        const point = mix(a, b, j / 3);
        const ray = j === 0 ? .09 : .02;
        rim.push(add(point, mix(color, silver, .11 + ray), 1));
      }
    }
    const inner = rim.map((_, i) => {
      const edge = positions.slice(rim[i] * 3, rim[i] * 3 + 3);
      return add(mix(center, edge, .56), mix(color, silver, i % 3 === 0 ? .29 : .18), 1);
    });
    for (let i = 0; i < rim.length; i++) {
      const next = (i + 1) % rim.length;
      indices.push(root, inner[i], inner[next], inner[i], rim[i], rim[next], inner[i], rim[next], inner[next]);
    }
  }
  // A true forked caudal fin, carried by the narrow peduncle.
  fin([[-.29, .024, 0], [-.46, .116, .003], [-.535, .142, 0],
    [-.505, .078, 0], [-.425, 0, 0], [-.505, -.078, 0], [-.535, -.142, 0],
    [-.46, -.116, -.003], [-.29, -.024, 0]], [-.325, 0, 0]);
  fin([[.075, .116, 0], [-.035, .174, 0], [-.09, .176, 0],
    [-.15, .146, 0], [-.19, .058, 0]], [-.055, .105, 0]);
  fin([[-.13, -.079, 0], [-.19, -.118, 0], [-.23, -.096, 0],
    [-.26, -.044, 0]], [-.19, -.064, 0], [.29, .46, .49]);
  for (const side of [-1, 1]) {
    // Short swept fins sit close to the shoulders, not open white wings.
    fin([[.205, -.026, side * .080], [.135, -.043, side * .120],
      [.068, -.049, side * .144], [.020, -.047, side * .139],
      [.052, -.032, side * .094], [.115, -.020, side * .083]],
    [.125, -.033, side * .100], [.30, .49, .52]);
    fin([[-.035, -.083, side * .040], [-.105, -.116, side * .078],
      [-.16, -.105, side * .070], [-.14, -.088, side * .049]],
    [-.083, -.092, side * .053], [.34, .51, .53]);
  }

  function sphere(center, scale, color, width = 12, height = 8) {
    const offset = positions.length / 3;
    for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) {
      const a = x / width * Math.PI * 2, b = y / height * Math.PI;
      add([center[0] + Math.cos(a) * Math.sin(b) * scale[0],
        center[1] + Math.cos(b) * scale[1], center[2] + Math.sin(a) * Math.sin(b) * scale[2]], color);
    }
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const a = offset + y * (width + 1) + x, b = a + width + 1;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  for (const side of [-1, 1]) {
    sphere([.329, .043, side * .046], [.020, .020, .010], [.57, .65, .60]);
    sphere([.331, .049, side * .053], [.012, .012, .005], [.009, .015, .019]);
    // The operculum is a fine physical strip, not a dark painted body outline.
    for (let j = 0; j < 9; j++) {
      const a = -.9 + j / 9 * 1.9, b = -.9 + (j + 1) / 9 * 1.9;
      const point = (angle, offset) => [.253 + .017 * Math.cos(angle) + offset,
        Math.sin(angle) * .082, side * (Math.cos(angle) * .073 + .0015)];
      const v = [add(point(a, -.0015), [.28, .44, .49]), add(point(a, .0015), silver),
        add(point(b, -.0015), [.28, .44, .49]), add(point(b, .0015), silver)];
      indices.push(v[0], v[1], v[2], v[2], v[1], v[3]);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('fishFin', new THREE.Float32BufferAttribute(finWeights, 1));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  // Duplicate ring endpoints are needed for indexing, but must share a
  // normal: otherwise one flank acquires an artificial seam in grazing light.
  const normals = geometry.attributes.normal;
  for (let i = 0; i < rings.length; i++) {
    const first = i * (sides + 1), last = first + sides;
    const n = new THREE.Vector3().fromBufferAttribute(normals, first)
      .add(new THREE.Vector3().fromBufferAttribute(normals, last)).normalize();
    normals.setXYZ(first, n.x, n.y, n.z); normals.setXYZ(last, n.x, n.y, n.z);
  }
  geometry.computeBoundingBox();
  // Include maximum tail bend in CPU frustum culling and shadow culling.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), .65);
  return geometry;
}

const swimmingVertex = `
uniform float fishPhase,fishAmplitude;
float fishTailWeight(float x){return clamp((.40-x)/.94,0.,1.);}
float fishBend(float x){
 float q=fishTailWeight(x);
 return fishAmplitude*q*q*sin(fishPhase-q*4.8);
}
float fishBendSlope(float x){
 float q=fishTailWeight(x);
 if(x>=.40||x<=-.54)return 0.;
 return -fishAmplitude/.94*(2.*q*sin(fishPhase-q*4.8)-4.8*q*q*cos(fishPhase-q*4.8));
}
`;

function applySwimming(material, uniforms, key) {
  const coastalCompile = material.onBeforeCompile;
  const coastalKey = material.customProgramCacheKey();
  material.onBeforeCompile = function(shader, renderer) {
    coastalCompile.call(this, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = swimmingVertex + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ntransformed.z+=fishBend(position.x);');
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>',
      '#include <beginnormal_vertex>\nobjectNormal.x-=fishBendSlope(position.x)*objectNormal.z;\nobjectNormal=normalize(objectNormal);');
    if (key === 'fish-body') {
      shader.vertexShader = 'attribute float fishFin;varying float vFishFin;varying vec3 vFishLocal;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvFishFin=fishFin;vFishLocal=position;');
      shader.fragmentShader = `varying float vFishFin;varying vec3 vFishLocal;
float fishPigment(vec3 p){
 return sin(p.x*39.+p.y*31.)*sin(p.z*58.-p.x*21.);
}
` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
        `#include <color_fragment>
        float fishBody=1.-vFishFin;
        // Broad silver shoulder, a restrained lateral line and low-contrast
        // pigment variation are readable without glittering subpixel scales.
        float fishShoulder=exp(-pow((vFishLocal.y-.018)/.034,2.));
        float fishLateral=exp(-pow((vFishLocal.y+.006)/.0045,2.))
          *smoothstep(-.26,-.12,vFishLocal.x)*(1.-smoothstep(.19,.29,vFishLocal.x));
        diffuseColor.rgb*=1.+fishBody*(fishPigment(vFishLocal)*.025-fishLateral*.055);
        diffuseColor.rgb+=vec3(.014,.023,.029)*fishShoulder*fishBody;
        `);
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor*=mix(1.14,.91,fishShoulder);
roughnessFactor=mix(roughnessFactor,.62,vFishFin);`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor=mix(metalnessFactor,metalnessFactor+.09,fishShoulder);
metalnessFactor=mix(metalnessFactor,.018,vFishFin);`);
    }
  };
  material.customProgramCacheKey = () => `${coastalKey}-${key}-swimming-v3`;
}

export function createFish(shared, {floorHeight, currentAt, seed = 0x4e49544f, count = 9} = {}) {
  const motion = createTidalFishMotion({currentAt, seed, count});
  const group = new THREE.Group(); group.name = 'Small silver-blue shoal';
  const geometry = createFishGeometry();
  const resources = [geometry];
  let disposed = false;
  const individuals = motion.fish.map(f => {
    const material = new THREE.MeshStandardMaterial({vertexColors: true, metalness: .11,
      roughness: .49, side: THREE.DoubleSide});
    // Nearby silver-blue, pearl-grey and faint sea-green individuals, all
    // within the existing shoal palette rather than brightly coloured species.
    const variation = f.colorVariation;
    material.color.setRGB(.93 + variation * .06, .965 + variation * .025, 1.015 - variation * .045);
    material.forceSinglePass = true;
    enhanceMaterial(material, shared);
    const depth = createCoastalDepth(shared);
    const uniforms = {fishPhase: {value: f.phase}, fishAmplitude: {value: .055}};
    applySwimming(material, uniforms, 'fish-body');
    applySwimming(depth, uniforms, 'fish-depth');
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Silver-blue fish ${f.id + 1}`;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.customDepthMaterial = depth;
    mesh.userData.fishId = f.id;
    group.add(mesh); resources.push(material, depth);
    return {mesh, uniforms};
  });

  function synchronize() {
    for (let i = 0; i < motion.fish.length; i++) {
      const f = motion.fish[i], {mesh, uniforms} = individuals[i];
      mesh.position.set(f.position.x, f.position.y, f.position.z);
      // The fish's head is local +X. Keep banking below five degrees.
      mesh.rotation.set(f.roll, -f.heading, f.pitch, 'YXZ');
      mesh.scale.setScalar(f.length);
      uniforms.fishPhase.value = f.phase;
      uniforms.fishAmplitude.value = .027 + Math.min(1.5, f.speed / f.length) * .043;
    }
    group.updateMatrixWorld(true);
  }
  synchronize();

  return {
    group,
    update(dt, animate = true, level = shared.level.value) {
      if (disposed) return;
      motion.update(dt, animate, level); synchronize();
    },
    diagnostics: () => ({...motion.diagnostics(), meshCount: individuals.length,
      trianglesPerFish: geometry.index.count / 3, physicalGeometry: true}),
    snapshot: () => motion.snapshot(),
    restore(saved) { const restored = motion.restore(saved); if (restored) synchronize(); return restored; },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const resource of resources) resource.dispose();
      group.removeFromParent(); group.clear();
    },
  };
}
