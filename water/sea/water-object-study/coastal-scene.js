import * as THREE from 'three';
import {createCoastalWaves} from './coastal-waves.js';
import {floorHeight,flowDirection,fishSurfaceFragment,fishCausticVertex,wetSegment} from './fish-field.js';
import {createFish} from './fish.js';
import {createCoastalWordmark,coastalWordmarkBounds,createReliefWordmark} from './coastal-wordmark.js';
import {vertex,causticFragment} from './shaders.js';
import {createBed,enhanceMaterial,createCoastalDepth} from './coastal-material.js';
import {createCoastalWater} from './coastal-water.js';
import {createCoastalLighting,fishSceneExposure} from './coastal-light.js';
import {coastalStateAt} from './coastal-state.js';
import {wetnessGridAt} from '../tide.js';
import {historyHeight,TIDAL_SCALE} from './tidal-scale.js';

// Mean-interface picking uses the same camera, four-metre field and dry-cell
// threshold as the accepted sample. Fine wave displacement stays on the GPU.
export function hitCoastalSurface(camera,rect,clientX,clientY,level,objectField){
 if(!(rect.width>0&&rect.height>0)||![clientX,clientY,level].every(Number.isFinite))return null;
 const u=(clientX-rect.left)/rect.width,v=(clientY-rect.top)/rect.height;
 if(u<0||u>1||v<0||v>1)return null;
 camera.updateMatrixWorld();
 const raycaster=new THREE.Raycaster();raycaster.setFromCamera(new THREE.Vector2(u*2-1,1-v*2),camera);
 const p=raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-level),new THREE.Vector3());
 if(!p)return null;
 const uv=[p.x/4+.5,p.z/4+.5],depth=level-floorHeight(p.x,p.z);
 if(!uv.every(value=>value>.01&&value<.99)||depth<=.008)return null;
 const viewDepth=-p.clone().applyMatrix4(camera.matrixWorldInverse).z;
 const brushRadius=17*2*viewDepth/(rect.height*camera.projectionMatrix.elements[5]);
 return {uv,depth,world:[p.x,p.y,p.z],brushRadius};
}

export function coastalWaveChange(previousHours,previousLevel,hours,level){
 if(previousHours!==null&&Math.abs(hours-previousHours)>.5||previousLevel!==null&&Math.abs(level-previousLevel)>.12)return 'clear';
 return previousLevel!==null&&level!==previousLevel?'remask':'none';
}

export function coastalCameraFraming(aspect){
 const desktop=16/9,portrait=390/844;
 if(aspect>desktop)return {fov:2*Math.atan(Math.tan(33.65*Math.PI/360)*desktop/aspect)*180/Math.PI,shiftX:0,shiftZ:.10*Math.min(1,(aspect-desktop)/(21/9-desktop))};
 const t=Math.min(1,Math.max(0,(desktop-aspect)/(desktop-portrait))),weight=t*t*(3-2*t);
 return {fov:33.65+13.35*weight,shiftX:-.32*weight,shiftZ:0};
}

export const coastalExposure=fishSceneExposure;

// The DOM experience owns observation time, animation time and input policy.
// This adapter owns only the accepted sample's rendering and GPU resources.
export async function createScene(canvas,{prepareWorld=null}={}){
 const cleanup=[],released=new Set();let disposed=false,renderer,waves,water,lighting;
 const release=resource=>{if(resource&&!released.has(resource)){released.add(resource);resource.dispose();if(resource.isTexture)resource.image?.close?.();}};
 const own=resource=>{cleanup.push(()=>release(resource));return resource;};
 function ownTree(root){
  cleanup.push(()=>root.traverse(node=>{
   release(node.geometry);
   for(const material of [...(Array.isArray(node.material)?node.material:[node.material]),node.customDepthMaterial]){
    if(!material)continue;
    for(const value of Object.values(material))if(value?.isTexture)release(value);
    release(material.userData.coastContact);release(material);
   }
  }));return root;
 }
 let inputs=[],motion=null,canInject=false,acceptedInputs=0,frameCount=0,renderMs=0,lastDraw=0,materialDiagnostic='live';
 let state=coastalStateAt(0),lastHours=null,lastLevel=null,comparisonLight=null;
 function endPointer(){motion=null;waves?.cancelInputs();}
 function leave(){inputs=[];endPointer();canInject=false;}
 function dispose(){
  if(disposed)return;disposed=true;leave();
  for(const close of cleanup.reverse())close();cleanup.length=0;
 }
 try{
  renderer=own(new THREE.WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true}));
  const gl=renderer.getContext();
  if(!renderer.capabilities.isWebGL2||!gl.getExtension('EXT_color_buffer_float'))throw Error('WebGL2 floating-point render targets are unavailable');
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(33.65,16/9,.08,25);
  camera.position.set(0,2.8,1.008);camera.lookAt(0,0,0);
  const wordmark=createCoastalWordmark();own(wordmark.texture);
  const n=384,terrainData=new Float32Array(n*n*4),flowData=new Float32Array(n*n*4);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const x=((i+.5)/n-.5)*4,z=((j+.5)/n-.5)*4,h=floorHeight(x,z),offset=(j*n+i)*4;
   terrainData.set([h,h,0,1],offset);
   const flow=flowDirection(x,z);flowData.set([...flow,0,1],offset);
  }
  function floatMap(data,size){const t=own(new THREE.DataTexture(data,size,size,THREE.RGBAFormat,THREE.FloatType));t.minFilter=t.magFilter=THREE.LinearFilter;t.needsUpdate=true;return t;}
  const terrainMap=floatMap(terrainData,n),flowMap=floatMap(flowData,n);
  waves=own(createCoastalWaves(renderer,terrainMap,flowMap));
  const surfaceTarget=own(new THREE.WebGLRenderTarget(768,768,{type:THREE.HalfFloatType,depthBuffer:false}));
  const causticTarget=own(new THREE.WebGLRenderTarget(1024,1024,{type:THREE.HalfFloatType,depthBuffer:false}));
  const wetSize=128,wetHeights=new Float32Array(wetSize*wetSize),wetData=new Uint8Array(wetSize*wetSize);
  for(let z=0;z<wetSize;z++)for(let x=0;x<wetSize;x++)wetHeights[z*wetSize+x]=historyHeight(floorHeight(((x+.5)/wetSize-.5)*4,((z+.5)/wetSize-.5)*4));
  const wetMap=own(new THREE.DataTexture(wetData,wetSize,wetSize,THREE.RedFormat));
  wetMap.minFilter=wetMap.magFilter=THREE.LinearFilter;wetMap.needsUpdate=true;
  const shared={level:{value:0},surfaceMap:{value:surfaceTarget.texture},causticMap:{value:causticTarget.texture},wetMap:{value:wetMap},waterEnabled:{value:1},underwaterSun:{value:new THREE.Vector3(0,1,0)}};
  const sim={...shared,stateMap:{value:waves.surfaceTexture},seconds:{value:8},lightDirection:{value:new THREE.Vector3(0,1,0)},diagnostic:{value:0}};
  const quadCamera=new THREE.OrthographicCamera(-1,1,1,-1,0,1),surfaceScene=new THREE.Scene(),causticScene=new THREE.Scene();
  surfaceScene.add(ownTree(new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({uniforms:{...sim,surfaceMap:{value:null},causticMap:{value:null}},vertexShader:vertex,fragmentShader:fishSurfaceFragment,depthTest:false,depthWrite:false}))));
  causticScene.add(ownTree(new THREE.Mesh(new THREE.PlaneGeometry(2,2,240,240),new THREE.ShaderMaterial({uniforms:{...sim,causticMap:{value:null}},vertexShader:fishCausticVertex,fragmentShader:causticFragment,depthTest:false,depthWrite:false,transparent:true,blending:THREE.AdditiveBlending}))));
  // Settle every loader before a failure cleanup, so a slower successful load
  // cannot leave resources behind after another request has already rejected.
  const assets=await Promise.allSettled([
   createBed(shared,null,{heightAt:floorHeight}).then(ownTree),
   createCoastalLighting(THREE,renderer,scene).then(own)
  ]);
  const failed=assets.find(result=>result.status==='rejected');if(failed)throw failed.reason;
  const [bed,light]=assets.map(result=>result.value);lighting=light;scene.add(bed);
  const pearlMaterial=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(.72,.69,.51),roughness:.27,metalness:.16});
  enhanceMaterial(pearlMaterial,shared);
  const lettering=createReliefWordmark(floorHeight,pearlMaterial,createCoastalDepth(shared));
  scene.add(ownTree(lettering.mesh));
  let framing=coastalCameraFraming(16/9),lastShot=-1;
  function compose(progress=state.progress){
   const t=Math.max(0,Math.min(1,progress/.43)),reveal=t*t*(3-2*t);
   const retreat=Math.max(0,Math.min(1,(progress-.58)/.42));
   const shot=reveal*(1-retreat*retreat*(3-2*retreat));
   if(Math.abs(shot-lastShot)<.00001)return;lastShot=shot;
   const portrait=camera.aspect<.8;
   const shiftZ=framing.shiftZ+.30+(portrait?.025:.045)*shot;
   const shiftX=framing.shiftX-.055*shot;
   camera.fov=framing.fov-1.45*shot;
   camera.position.set(shiftX,2.8,1.008+shiftZ);
   camera.lookAt(shiftX,-.10,shiftZ);camera.updateProjectionMatrix();
  }
  const fish=own(createFish(shared,{floorHeight,currentAt:(x,z)=>{
   const direction=flowDirection(x,z),strength=Math.max(-1,Math.min(1,state.tideRate/(.15*TIDAL_SCALE)));
   return direction.map(v=>v*.016*strength);
  }}));scene.add(fish.group);
  water=own(createCoastalWater(renderer,scene,camera,shared));
  water.uniforms.skyMap.value=lighting.reflectionTexture;
  const wet=uv=>uv?.length===2&&uv.every(value=>Number.isFinite(value)&&value>.01&&value<.99)&&floorHeight((uv[0]-.5)*4,(uv[1]-.5)*4)<shared.level.value-.008;
  function draw({world,ambientSeconds=0,dt=0,animate=false}={}){
   if(disposed||gl.isContextLost()||!world)return;
   const started=performance.now();state=coastalStateAt(world.elapsedHours);shared.level.value=state.tideOffset;compose(world.progress);
   if(lastHours!==state.elapsedHours){wetnessGridAt({heights:wetHeights,floodThresholds:wetHeights},state.elapsedHours,wetData);wetMap.needsUpdate=true;}
   canInject=animate;if(!animate){inputs=[];endPointer();}
   const change=lastLevel!==null&&state.tideOffset!==lastLevel?'remask':'none';
   if(change==='clear'){inputs=[];motion=null;waves.clear();}
   else if(change==='remask'){
    inputs=inputs.filter(impulse=>wet(impulse.at));
    if(motion&&!wetSegment(motion.from,motion.to,state.tideOffset))endPointer();
    waves.remask(state.tideOffset);
   }
   const flush=lastHours===null||change==='clear'||!animate;
   lastHours=state.elapsedHours;lastLevel=state.tideOffset;
   if(animate){
    const stepSeconds=Math.min(Math.max(dt,0),.05);
    // The reference depresses one narrow, complete pointer segment per draw.
    // Derive force after DOM events are combined, not once for each event.
    if(motion){
     const distance=Math.hypot(...motion.to.map((value,i)=>value-motion.from[i]))*4;
     motion.strength=(.001+Math.min(.003,distance*.075))*(motion.gain??1);
    }
    waves.step({dt:stepSeconds,level:state.tideOffset,motion,taps:inputs,animate:true,flowStrength:Math.max(-1,Math.min(1,state.tideRate/(.15*TIDAL_SCALE)))});inputs=[];motion=null;
   }
   sim.stateMap.value=waves.surfaceTexture;sim.seconds.value=8+ambientSeconds;
   water.uniforms.touchMap.value=waves.surfaceTexture;
   const solar=comparisonLight===null?state.solar:coastalStateAt(comparisonLight).solar;
   lighting.update(solar);if(flush)lighting.flush();
   water.uniforms.skyIntensity.value=scene.backgroundIntensity;
   renderer.toneMappingExposure=coastalExposure(solar.ambientDaylight,solar.direction[1]);
   sim.lightDirection.value.copy(lighting.keyDirection);
   shared.underwaterSun.value.copy(sim.lightDirection.value);
   water.uniforms.sunDirection.value.copy(lighting.sunDirection);water.uniforms.sunColor.value.copy(lighting.sunIrradiance);
   water.uniforms.moonDirection.value.copy(lighting.moonDirection);water.uniforms.moonColor.value.copy(lighting.moonIrradiance);
   fish.update(animate?dt:0,animate,state.tideOffset);
   renderer.setRenderTarget(surfaceTarget);renderer.render(surfaceScene,quadCamera);
   renderer.setRenderTarget(causticTarget);renderer.setClearColor(0,0);renderer.clear();renderer.render(causticScene,quadCamera);renderer.setRenderTarget(null);
   water.render(materialDiagnostic==='live');frameCount++;lastDraw=performance.now();renderMs=lastDraw-started;
  }
  let lastWidth=0,lastHeight=0,lastRatio=0;
  function resize(){
    if(disposed)return;
    const rect=canvas.getBoundingClientRect(),width=Math.max(1,rect.width),height=Math.max(1,rect.height);
    const ratio=Math.min(globalThis.devicePixelRatio||1,1.5,Math.sqrt(1600000/(width*height)));
    if(width===lastWidth&&height===lastHeight&&ratio===lastRatio)return;
    lastWidth=width;lastHeight=height;lastRatio=ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width,height,false);camera.aspect=width/height;
    framing=coastalCameraFraming(camera.aspect);lastShot=-1;compose(state.progress);
    // Recompose the submerged wordmark for narrow screens.
    // Keep the camera inside the simulated water field, rather than zooming out
    // to expose a strip of water that cannot respond to touch.
    wordmark.bounds.fromArray(coastalWordmarkBounds(camera.aspect));lettering.recompose(camera.aspect);
    water.resize(canvas.width,canvas.height);
  }
  function hit(clientX,clientY,world){
   if(disposed||gl.isContextLost())return null;
   const level=world?coastalStateAt(world.elapsedHours).tideOffset:shared.level.value;
   return hitCoastalSurface(camera,canvas.getBoundingClientRect(),clientX,clientY,level);
  }
  // A 17 CSS-pixel brush is projected at the hit depth; keep the established
  // geometry and camera while avoiding the former broad seven-centimetre wake.
  function move({from,to,duration,radius=.035,gain=1}){
   if(disposed||!canInject||gl.isContextLost()||!wetSegment(from,to,shared.level.value)||!(duration>0)||!Number.isFinite(duration))return;
   const next={from:[...from],to:[...to],radius:Math.max(.015,Math.min(.08,radius)),gain:Math.max(0,Math.min(1,Number.isFinite(gain)?gain:1))};
   motion=motion&&wetSegment(motion.from,next.to,shared.level.value)?{...next,from:motion.from}:next;acceptedInputs++;
  }
  function inject({from,to=from,strength=.004,radius=.045}){
   if(disposed||!canInject||gl.isContextLost()||!Number.isFinite(strength)||!Number.isFinite(radius)||!strength)return;
   const at=to?.uv||to;if(!wet(at)||inputs.length>=8)return;
   inputs.push({at:[...at],strength:Math.max(0,Math.min(.012,strength)),radius:Math.max(.015,Math.min(.08,radius))});acceptedInputs++;
  }
  function setComparisonLight(hours=null){comparisonLight=Number.isFinite(hours)?hours:null;}
  function setReflectionDiagnostic(mode){if(disposed||gl.isContextLost()||![0,1,2,3].includes(mode))return;water.uniforms.reflectionDiagnostic.value=mode;water.render();}
  function clearWaves(){if(disposed)return;inputs=[];motion=null;waves.clear();}
  function setMaterialDiagnostic(mode){materialDiagnostic=mode==='no-water'?'no-water':'live';water.render(materialDiagnostic==='live');}
  function exportState(){return {fish:fish.snapshot()};}
  function restoreState(saved){return saved?.fish?fish.restore(saved.fish):false;}
  // Manual GPU inspection only. Never read back a render target in the loop.
  function probeSurface(points){
   return points.map(([x,z])=>{
    const size=surfaceTarget.width,ix=Math.max(0,Math.min(size-1,Math.floor((x/4+.5)*size))),iz=Math.max(0,Math.min(size-1,Math.floor((z/4+.5)*size)));
    const data=new Uint16Array(4);renderer.readRenderTargetPixels(surfaceTarget,ix,iz,1,1,data);
    return {point:[((ix+.5)/size-.5)*4,((iz+.5)/size-.5)*4],surface:Array.from(data.slice(0,3),THREE.DataUtils.fromHalfFloat)};
   });
  }
  resize();
  if(prepareWorld){
    // The portfolio is fixed at one tide/light. Compile the actual lit shader
    // variants asynchronously before exposing the canvas. KHR_parallel_shader_compile
    // avoids blocking input on their first visible render (where supported).
    state=coastalStateAt(prepareWorld.elapsedHours);shared.level.value=state.tideOffset;
    lighting.update(state.solar);
    renderer.toneMappingExposure=coastalExposure(state.solar.ambientDaylight,state.solar.direction[1]);
    await renderer.compileAsync(surfaceScene,quadCamera);
    await renderer.compileAsync(causticScene,quadCamera);
    await renderer.compileAsync(scene,camera);
  }
  return {draw,resize,hit,move,inject,setComparisonLight,endPointer,leave,clearWaves,setReflectionDiagnostic,setMaterialDiagnostic,exportState,restoreState,probeSurface,dispose,renderer,waves,
   get diagnostics(){camera.updateMatrixWorld();return {coastMode:'tidal-ocean-v1.1',fish:fish.diagnostics(),wordmark:wordmark.bounds.toArray(),lighting:lighting.diagnostics,waves:waves.diagnostics,elapsedHours:state.elapsedHours,tideOffset:state.tideOffset,level:state.tideOffset,acceptedInputs,frameCount,renderMs,lastDraw,disposed,webgl2:renderer.capabilities.isWebGL2,size:[canvas.width,canvas.height],camera:{projectionMatrix:camera.projectionMatrix.toArray(),matrixWorldInverse:camera.matrixWorldInverse.toArray(),position:camera.position.toArray(),aspect:camera.aspect},resources:{geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,programs:renderer.info.programs?.length??0},contextLost:gl.isContextLost()};}
  };
 }catch(error){dispose();throw error;}
}
