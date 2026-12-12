import { loadEnvironment } from './environment.js';
import { createReflectionSource } from './coastal-reflection-source.js';
import {coastalSkySettings,skyDiffuseLuminance,noonElevation,fishSkyPalette} from './coastal-light-model.js';
export {coastalSkySettings,skyDiffuseLuminance,fishSkyPalette,fishSceneExposure} from './coastal-light-model.js';

// The captured daylight HDR and its extracted sun share one radiometric scale.
// Low night values include a small display-adaptation allowance; they are not lux.
export async function createCoastalLighting(THREE, renderer, scene) {
  const captured = await loadEnvironment();
  // One sunless, de-haloed source supplies both reflected and diffuse light.
  // Preserve the accepted noon horizontal illuminance, not the old broad halo.
  const { data, width, height } = captured.texture.image;
  const sourceElevation=Math.asin(captured.sunDirection.y);
  const clean=createReflectionSource(data,width,height,captured.sunDirection);
  const priorDiffuse=skyDiffuseLuminance(data,width,height,sourceElevation,noonElevation);
  const cleanDiffuse=skyDiffuseLuminance(clean,width,height,sourceElevation,noonElevation);
  captured.exposure*=priorDiffuse/Math.max(cleanDiffuse,1e-6);
  captured.texture.image.data=clean;captured.texture.needsUpdate=true;
  const luminance = v => .2126 * v.x + .7152 * v.y + .0722 * v.z;
  const noonIrradiance = luminance(captured.sunIrradiance);
  const previousEnvironment = scene.environment, previousBackground = scene.background;
  const previousEnvironmentIntensity = scene.environmentIntensity, previousBackgroundIntensity = scene.backgroundIntensity;
  const generator = new THREE.PMREMGenerator(renderer);
  generator.compileEquirectangularShader();
  const skyTarget = new THREE.WebGLRenderTarget(1024, 512, {
    type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,generateMipmaps:true,
  });
  skyTarget.texture.mapping = THREE.EquirectangularReflectionMapping;
  skyTarget.texture.wrapS = THREE.RepeatWrapping;
  // Diffuse and rough material lighting needs a smaller angular bandwidth
  // than the directly visible water glints. Keep those glints at full size.
  const environmentSkyTarget = new THREE.WebGLRenderTarget(512,256,{
    type:THREE.HalfFloatType,depthBuffer:false,
    minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter,
  });
  environmentSkyTarget.texture.mapping=THREE.EquirectangularReflectionMapping;
  environmentSkyTarget.texture.wrapS=THREE.RepeatWrapping;
  const source=sourceElevation/(Math.PI/2),target=noonElevation/(Math.PI/2);
  const uniforms = {
    capturedSky: { value: captured.texture }, capturedExposure: { value: captured.exposure },
    captureYaw: { value: -Math.PI/2-Math.PI/10-Math.atan2(captured.sunDirection.z,captured.sunDirection.x) },
    captureWarp: { value: target*(1-source)/(source*(1-target)) },
    capturedDiffuse: { value: cleanDiffuse*captured.exposure },
    sunDirection: { value: new THREE.Vector3() }, skyColor: { value: new THREE.Vector3() },
    dayBlend: { value: 1 }, hdrBlend: { value: 1 }, horizonGlow: { value: 0 }, cloudContrast:{value:.85},
    zenithColor:{value:new THREE.Vector3()},horizonColor:{value:new THREE.Vector3()},
    cloudColor:{value:new THREE.Vector3()},cloudEdge:{value:new THREE.Vector3()},
    warmth:{value:0},afterglow:{value:0},cloudRadiance:{value:0},
  };
  const skyMaterial = new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D capturedSky;
      uniform float capturedExposure, captureYaw, captureWarp, capturedDiffuse, dayBlend, hdrBlend, horizonGlow, cloudContrast;
      uniform float warmth,afterglow,cloudRadiance;
      uniform vec3 sunDirection, skyColor,zenithColor,horizonColor,cloudColor,cloudEdge;
      const float PI=3.141592653589793;
      void main(){
        float longitude=(vUv.x-.5)*2.*PI, latitude=(vUv.y-.5)*PI;
        vec3 direction=vec3(cos(latitude)*cos(longitude),sin(latitude),cos(latitude)*sin(longitude));
        // Clouds stay in the coast's world frame; the sun no longer drags the
        // photograph around or compresses its structure into the dusk horizon.
        float height=max(latitude/(PI*.5),0.);
        float sampleLatitude=latitude>0.?height/(captureWarp+(1.-captureWarp)*height):latitude/(PI*.5);
        vec2 uv=vec2(fract(vUv.x-captureYaw/(2.*PI)),.5+.5*sampleLatitude);
        vec3 captured=texture2D(capturedSky,uv).rgb*capturedExposure;
        float structure=clamp(sqrt(max(dot(captured,vec3(.2126,.7152,.0722)),0.)/capturedDiffuse),.65,1.55);
        float cloud=mix(1.,structure,cloudContrast);
        float up=max(direction.y,0.);
        vec3 twilight=mix(horizonColor,zenithColor,pow(up,.45));
        vec2 horizontalSun=normalize(sunDirection.xz+vec2(.00001));
        float towardSun=pow(max(dot(normalize(direction.xz+vec2(.00001)),horizontalSun),0.),3.);
        float lowBand=exp(-abs(direction.y)*5.);
        twilight+=cloudColor*.62*horizonGlow*towardSun*lowBand;
        twilight*=mix(.24,1.,smoothstep(-.12,.10,direction.y));
        // Preserve real captured cloud structure while opening its blue-green
        // daylight colour. No screen-space tint: these are world sky rays,
        // sampled by water reflection and integrated by the shared PMREM.
        // Preserve the HDR's energy and broad weather variation without
        // reflecting its photographic cloud edges as crumpled white patches.
        float capturedLuma=max(dot(captured,vec3(.2126,.7152,.0722)),.001);
        vec3 clearHue=mix(horizonColor,zenithColor,pow(up,.55));
        float hueLuma=dot(clearHue,vec3(.2126,.7152,.0722));
        vec3 clearSky=clearHue/max(hueLuma,.05)*capturedDiffuse;
        clearSky*=mix(.55,1.80,smoothstep(.55,1.55,structure));
        vec3 daylight=mix(twilight*cloud,clearSky,hdrBlend);
        // A small luminous opening occupies a fixed part of the sky. Its
        // colour changes with solar altitude; actual water normals break its
        // reflection into separated glints without an added screen effect.
        vec3 bank=normalize(vec3(.05,.94,-.34));
        vec3 bankU=normalize(cross(vec3(0.,1.,0.),bank));
        vec3 bankV=cross(bank,bankU);
        float facing=max(dot(direction,bank),.001);
        float u=atan(dot(direction,bankU),facing);
        float v=atan(dot(direction,bankV),facing);
        float thickness=mix(.80,1.20,smoothstep(.65,1.55,structure));
        // A compact luminous opening replaces the long angular stripe. The
        // stripe produced closed contour loops in reflection, unlike sea glints.
        float along=u*.87+v*.49,across=-u*.49+v*.87;
        float mainSheet=exp(-pow(across/(.014*thickness),2.)-pow(along/.036,2.));
        float softSheet=exp(-pow(across/.060,2.)-pow(along/.12,2.));
        float bankShape=(mainSheet+.012*softSheet)*smoothstep(.25,.75,dot(direction,bank));
        float cloudTexture=mix(.94,1.06,smoothstep(.7,1.35,structure));
        vec3 daylightCloud=mix(vec3(.98,.87,.67),cloudColor,warmth)*mainSheet;
        daylightCloud+=mix(vec3(.61,.78,.95),cloudEdge,warmth)*softSheet*.012;
        daylight+=daylightCloud*cloudRadiance*cloudTexture*smoothstep(.25,.75,dot(direction,bank));
        // Borrow only bounded cloud structure at night, never daylight radiance.
        vec3 night=mix(vec3(.28,.39,.70),vec3(.08,.17,.39),pow(up,.45));
        night*=mix(.25,1.,smoothstep(-.12,.10,direction.y))*cloud;
        night+=vec3(.72,.83,1.)*bankShape*4.*cloudTexture;
        gl_FragColor=vec4(mix(night,daylight,dayBlend),1.);
      }
    `,
  });
  const skyScene = new THREE.Scene();
  const skyGeometry = new THREE.PlaneGeometry(2, 2);
  skyScene.add(new THREE.Mesh(skyGeometry, skyMaterial));
  const skyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function directional() {
    const light = new THREE.DirectionalLight(0xffffff, 0);
    light.castShadow = true;
    light.shadow.mapSize.set(2048, 2048);
    Object.assign(light.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: .1, far: 18 });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = -.00008;
    light.shadow.normalBias = .002;
    light.target.position.set(0, -.06, 0);
    scene.add(light, light.target);
    return light;
  }
  const sun = directional(), moon = directional(),atmosphere=directional();
  // The luminous cirrus bank supplies a broad civil-twilight key. Resolve its
  // direction here so fish silhouettes and water-focused light remain readable
  // after sunset, rather than asking exposure to amplify a flat ambient fill.
  // Its broad penumbra is intentionally distinct from the solar shadow.
  atmosphere.shadow.radius=5;
  const atmosphericDirection=new THREE.Vector3(.40,.82,-.46).normalize();
  atmosphere.position.copy(atmosphericDirection).multiplyScalar(7).add(atmosphere.target.position);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const sunIrradiance = new THREE.Vector3(), moonIrradiance = new THREE.Vector3();
  const sunRadiance = new THREE.Vector3(), moonRadiance = new THREE.Vector3();
  const sunDirection = new THREE.Vector3(), moonDirection = new THREE.Vector3();
  const keyDirection=new THREE.Vector3(),keyIrradiance=new THREE.Vector3(),atmosphericIrradiance=new THREE.Vector3();
  const solarSolidAngle = 2 * Math.PI * (1 - Math.cos(.00465));
  const moonSolidAngle = 2 * Math.PI * (1 - Math.cos(.0045));
  let environmentTarget = null, lastBakeTime = -Infinity, lastChangeTime = 0;
  let bakedShape = [], targetShape = [], priorShape = [], skyShape = [], disposed = false;
  let skyUpdates=0,environmentBakes=0,skySubmitMs=0,environmentSubmitMs=0;
  const difference = (a, b) => a.length !== b.length ? Infinity : Math.max(...a.map((value, i) => Math.abs(value - b[i])));

  function renderSky(target) {
    const oldTarget = renderer.getRenderTarget();
    const oldFace = renderer.getActiveCubeFace(), oldMipmap = renderer.getActiveMipmapLevel();
    renderer.setRenderTarget(target);
    renderer.render(skyScene, skyCamera);
    renderer.setRenderTarget(oldTarget, oldFace, oldMipmap);
  }
  function bake(now) {
    const started=performance.now();
    renderSky(environmentSkyTarget);
    environmentTarget = generator.fromEquirectangular(environmentSkyTarget.texture, environmentTarget);
    scene.environment = environmentTarget.texture;
    // Sharing the same PMREM avoids Three's cached equirectangular background going stale.
    scene.background = environmentTarget.texture;
    bakedShape = [...targetShape];
    lastBakeTime = now;
    environmentBakes++;environmentSubmitMs=performance.now()-started;
  }

  function update(solar) {
    if (disposed) return;
    // This concept shelf is rotated 18 degrees relative to the north frame.
    sunDirection.fromArray(solar.direction).applyAxisAngle(new THREE.Vector3(0,1,0),Math.PI/10).normalize();
    moonDirection.fromArray(solar.moonDirection).applyAxisAngle(new THREE.Vector3(0,1,0),Math.PI/10).normalize();
    sun.position.copy(sunDirection).multiplyScalar(7).add(sun.target.position);
    moon.position.copy(moonDirection).multiplyScalar(7).add(moon.target.position);
    // The clear-water study uses a less amber solar spectrum. Retain the
    // solar model's continuous warmth while leaving champagne to reflection.
    sun.color.setRGB(1,solar.color[1]*.60+.94*.40,solar.color[2]*.60+.84*.40,THREE.LinearSRGBColorSpace);
    moon.color.setRGB(.78,.87,1,THREE.LinearSRGBColorSpace);
    sun.intensity = noonIrradiance * solar.intensity;
    moon.intensity = .075 * solar.moonVisibility;
    // Keep the light/shadow slot count stable. Toggling .visible at dusk
    // changes NUM_DIR_LIGHTS and synchronously compiles every scene material.
    // Zero radiance disables a source without changing shader structure.
    sunIrradiance.set(sun.color.r, sun.color.g, sun.color.b).multiplyScalar(sun.intensity);
    moonIrradiance.set(moon.color.r, moon.color.g, moon.color.b).multiplyScalar(moon.intensity);
    sunRadiance.copy(sunIrradiance).divideScalar(solarSolidAngle);
    moonRadiance.copy(moonIrradiance).divideScalar(moonSolidAngle);

    const sky=coastalSkySettings(solar),palette=fishSkyPalette(solar);
    atmosphere.color.setRGB(...palette.atmosphericColor,THREE.LinearSRGBColorSpace);
    atmosphere.intensity=palette.atmosphericStrength;
    for(const source of [sun,moon,atmosphere]){
      const active=source.intensity>.00001;
      source.shadow.intensity=active?1:0;
      source.shadow.autoUpdate=active||!source.shadow.map;
    }
    // Continuous source direction through dusk avoids a reflected-shadow jump
    // when the sun crosses the horizon. Night and day retain their real axes.
    const atmosphericWeight=atmosphere.intensity*atmosphericDirection.y;
    const sunWeight=sun.intensity*Math.max(0,sunDirection.y);
    const moonWeight=moon.intensity*Math.max(0,moonDirection.y);
    keyDirection.copy(sunDirection).multiplyScalar(sunWeight)
      .addScaledVector(moonDirection,moonWeight).addScaledVector(atmosphericDirection,atmosphericWeight).normalize();
    if(keyDirection.lengthSq()<.001)keyDirection.copy(atmosphericDirection);
    atmosphericIrradiance.set(atmosphere.color.r,atmosphere.color.g,atmosphere.color.b).multiplyScalar(atmosphere.intensity);
    keyIrradiance.copy(sunIrradiance).add(moonIrradiance).add(atmosphericIrradiance);
    uniforms.dayBlend.value = sky.dayBlend;
    uniforms.hdrBlend.value = sky.hdrBlend;
    uniforms.cloudContrast.value=sky.cloudContrast;
    uniforms.horizonGlow.value = solar.horizonGlow;
    uniforms.sunDirection.value.copy(sunDirection);
    uniforms.skyColor.value.fromArray(solar.skyColor);
    uniforms.zenithColor.value.fromArray(palette.zenith);
    uniforms.horizonColor.value.fromArray(palette.horizon);
    uniforms.cloudColor.value.fromArray(palette.cloudColor);
    uniforms.cloudEdge.value.fromArray(palette.cloudEdge);
    uniforms.warmth.value=palette.warmth;
    uniforms.afterglow.value=palette.afterglow;
    uniforms.cloudRadiance.value=palette.cloudRadiance;
    // Visible reflection must follow the same frame's sun and exposure. Only
    // rough-material convolution is throttled; it no longer holds the direct
    // reflection texture frozen between expensive PMREM updates.
    scene.environmentIntensity = scene.backgroundIntensity = sky.environmentIntensity;
    targetShape = [uniforms.dayBlend.value, uniforms.hdrBlend.value, solar.horizonGlow, palette.warmth,palette.afterglow,...solar.skyColor, ...solar.direction];
    const now = performance.now();
    if (difference(targetShape, priorShape) > .00001) lastChangeTime = now;
    priorShape = [...targetShape];
    if(difference(targetShape,skyShape)>.0000001){
      const started=performance.now();renderSky(skyTarget);
      skyShape=[...targetShape];skyUpdates++;skySubmitMs=performance.now()-started;
    }
    const pending = difference(targetShape, bakedShape);
    if (!environmentTarget ||
      (now - lastBakeTime > 100 && (pending > .006 || pending > .0000001 && now - lastChangeTime > 120))) bake(now);
  }

  function dispose() {
    disposed = true;
    scene.remove(sun, sun.target, moon, moon.target,atmosphere,atmosphere.target);
    sun.shadow.dispose(); moon.shadow.dispose();atmosphere.shadow.dispose();
    if (scene.environment === environmentTarget?.texture) scene.environment = previousEnvironment;
    if (scene.background === environmentTarget?.texture) scene.background = previousBackground;
    scene.environmentIntensity = previousEnvironmentIntensity;
    scene.backgroundIntensity = previousBackgroundIntensity;
    environmentTarget?.dispose(); skyTarget.dispose(); environmentSkyTarget.dispose();captured.texture.dispose();
    skyGeometry.dispose(); skyMaterial.dispose(); generator.dispose();
  }
  return {
    update, dispose, sun, moon,atmosphere,keyDirection,keyIrradiance, sunDirection, moonDirection, sunIrradiance, moonIrradiance, sunRadiance, moonRadiance,
    get reflectionTexture() { return skyTarget.texture; },
    get environmentTexture() { return environmentTarget?.texture ?? null; },
    get diagnostics(){return {skyUpdates,environmentBakes,skySubmitMs,environmentSubmitMs,pendingEnvironment:difference(targetShape,bakedShape)};},
    flush() { if (!disposed && targetShape.length && difference(targetShape,bakedShape)>.0000001) bake(performance.now()); },
  };
}
