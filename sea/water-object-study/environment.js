import { FloatType, RepeatWrapping, Vector3 } from 'three';
import { HDRLoader } from '../node_modules/three/examples/jsm/loaders/HDRLoader.js';

const TAU = Math.PI * 2;
const luminance = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;

// HDRLoader parses -Y +X scanlines from the top down and sets flipY=true.
// GPU sampling: (atan(z,x)/2PI+.5, asin(y)/PI+.5). CPU row 0 is +Y.
function pixelDirection(x, y, width, height, out) {
  const theta = Math.PI * (y + .5) / height;
  const phi = TAU * ((x + .5) / width - .5);
  return out.set(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
}

// Three.js real SH order: 1, y, z, x, xy, yz, 3z²-1, xz, x²-y².
function shBasis({ x, y, z }, out) {
  out[0] = .28209479177387814;
  out[1] = .4886025119029199 * y;
  out[2] = .4886025119029199 * z;
  out[3] = .4886025119029199 * x;
  out[4] = 1.0925484305920792 * x * y;
  out[5] = 1.0925484305920792 * y * z;
  out[6] = .31539156525252005 * (3 * z * z - 1);
  out[7] = 1.0925484305920792 * x * z;
  out[8] = .5462742152960396 * (x * x - y * y);
}

// Separated so the solid-angle integration can be tested without a WebGL context.
export function integrateEnvironment(source, width, height) {
  const data = new Float32Array(source);
  const direction = new Vector3();
  let peak = -1, peakIndex = 0;
  for (let y = 0; y < height / 2; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const value = luminance(data[i], data[i + 1], data[i + 2]);
      if (value > peak) { peak = value; peakIndex = i / 4; }
    }
  }
  const initialSun = pixelDirection(peakIndex % width, Math.floor(peakIndex / width), width, height, new Vector3());
  const sunDirection = new Vector3();
  // The finite HDR pixel footprint exceeds the physical solar radius at 1k.
  const coreRadius = Math.max(.014, 2 * Math.PI / height);
  const coreCos = Math.cos(coreRadius);
  const innerRingCos = Math.cos(coreRadius * 1.5);
  const outerRingCos = Math.cos(coreRadius * 2.5);
  const background = new Vector3();
  let backgroundWeight = 0;

  for (let y = 0; y < height; y++) {
    const solidAngle = TAU / width * (Math.cos(Math.PI * y / height) - Math.cos(Math.PI * (y + 1) / height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixelDirection(x, y, width, height, direction);
      const alignment = direction.dot(initialSun);
      const value = luminance(data[i], data[i + 1], data[i + 2]);
      if (alignment > coreCos) sunDirection.addScaledVector(direction, value * solidAngle);
      if (alignment < innerRingCos && alignment > outerRingCos) {
        background.x += data[i] * solidAngle;
        background.y += data[i + 1] * solidAngle;
        background.z += data[i + 2] * solidAngle;
        backgroundWeight += solidAngle;
      }
    }
  }
  sunDirection.normalize();
  background.divideScalar(backgroundWeight || 1);

  const diffuseSH = Array.from({ length: 9 }, () => new Vector3());
  const sunIrradiance = new Vector3();
  const basis = new Float64Array(9);
  let skyEnergy = 0, skySolidAngle = 0, skyRadianceLimit = 0;
  for (let y = 0; y < height; y++) {
    const solidAngle = TAU / width * (Math.cos(Math.PI * y / height) - Math.cos(Math.PI * (y + 1) / height));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      pixelDirection(x, y, width, height, direction);
      // Remove only the direct source. Keep its surrounding sky glow in the map.
      if (direction.dot(sunDirection) > coreCos) {
        for (let c = 0; c < 3; c++) {
          const residual = Math.max(0, data[i + c] - background.getComponent(c));
          sunIrradiance.setComponent(c, sunIrradiance.getComponent(c) + residual * solidAngle);
          data[i + c] -= residual;
        }
      }
      shBasis(direction, basis);
      for (let j = 0; j < 9; j++) {
        const weight = basis[j] * solidAngle;
        diffuseSH[j].x += data[i] * weight;
        diffuseSH[j].y += data[i + 1] * weight;
        diffuseSH[j].z += data[i + 2] * weight;
      }
      if (direction.y > 0) {
        const value = luminance(data[i], data[i + 1], data[i + 2]);
        skyEnergy += value * solidAngle;
        skySolidAngle += solidAngle;
        skyRadianceLimit = Math.max(skyRadianceLimit, value);
      }
    }
  }
  const exposure = .4 / Math.max(skyEnergy / skySolidAngle, 1e-6);
  // Cosine convolution divided by PI: band multipliers 1, 2/3, 1/4.
  for (let j = 0; j < 9; j++) diffuseSH[j].multiplyScalar(exposure * (j === 0 ? 1 : j < 4 ? 2 / 3 : 1 / 4));
  sunIrradiance.multiplyScalar(exposure);
  return { data, sunDirection, sunIrradiance, diffuseSH, exposure, skyRadianceLimit };
}

export async function loadEnvironment() {
  const texture = await new HDRLoader().setDataType(FloatType).loadAsync(new URL('./assets/pbr/sky.hdr', import.meta.url).href);
  const { width, height, data } = texture.image;
  const lighting = integrateEnvironment(data, width, height);
  texture.image.data = lighting.data;
  texture.wrapS = RepeatWrapping;
  texture.needsUpdate = true;
  const { data: unused, ...result } = lighting;
  // Only texture samples need exposure; diffuseSH and sunIrradiance include it.
  return { texture, ...result };
}
