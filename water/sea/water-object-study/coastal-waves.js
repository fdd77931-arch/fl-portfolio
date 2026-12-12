import {Scene,OrthographicCamera,PlaneGeometry,Mesh,ShaderMaterial,WebGLRenderTarget,FloatType,RGBAFormat,NearestFilter,LinearFilter,GLSL3,Vector4,Color} from 'three';
import {MAX_CURRENT_SPEED} from '../currents.js';

// A reference-authored touch response, not a physical gravity-wave prediction.
// Keep height and slope in world units so all three optical paths share a field.
export const COASTAL_WAVE_GRID=Object.freeze({resolution:512,span:4,step:1/120,wetDepth:.008,maxSpeed:.64});
const {resolution:N,span:SPAN,step:DT,wetDepth:DRY}=COASTAL_WAVE_GRID;
const DX=SPAN/N,MAX_INPUTS=8;
export const coastalWaveSpeed=depth=>.35+.29*(1-Math.exp(-Math.max(0,depth)/.28));

const VERTEX='out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position,1.);}';
const TERRAIN=`
uniform sampler2D stateMap,terrainMap;
uniform float level;
const vec2 CELL=vec2(1./${N}.);
// The adapter terrain and the simulation both register texel cell centres.
float depthAt(vec2 uv){
 if(any(lessThan(uv,CELL*.499))||any(greaterThan(uv,1.-CELL*.499)))return 0.;
 vec2 bed=texture(terrainMap,uv).rg;
 float depth=level-bed.r;
 return depth>${DRY}&&level>=bed.g-.0005?depth:0.;
}
`;
const SIM=`precision highp float;in vec2 vUv;out vec4 color;${TERRAIN}
uniform float dt;
uniform vec4 segments[${MAX_INPUTS}],parameters[${MAX_INPUTS}];
uniform int inputCount;
float speedSquared(float depth){float c=.35+.29*(1.-exp(-depth/.28));return c*c;}
float flux(vec2 uv,float speed2,float height){
 float other=depthAt(uv);
 // One shared face value gives equal/opposite flux. Dry faces are impermeable.
 float otherSpeed2=speedSquared(other);
 float face=other>0.?2.*speed2*otherSpeed2/(speed2+otherSpeed2):0.;
 return face*(texture(stateMap,uv).r-height);
}
void main(){
 float depth=depthAt(vUv);if(depth==0.){color=vec4(0.,0.,0.,1.);return;}
 vec2 state=texture(stateMap,vUv).rg;float speed2=speedSquared(depth);
 float divergence=flux(vUv-vec2(CELL.x,0.),speed2,state.x)+flux(vUv+vec2(CELL.x,0.),speed2,state.x)
                 +flux(vUv-vec2(0.,CELL.y),speed2,state.x)+flux(vUv+vec2(0.,CELL.y),speed2,state.x);
 float edge=min(min(vUv.x,vUv.y),min(1.-vUv.x,1.-vUv.y))*${SPAN}.;
 float absorber=1.-smoothstep(0.,.28,edge);
 float damping=.82+1.5*exp(-depth/.045)+8.*absorber*absorber;
 float velocity=(state.y+dt*${(1/(DX*DX)).toFixed(1)}*divergence)*exp(-damping*dt);
 // Lenn retains .9996 of height per 120 Hz tick. This also relaxes the
 // zero-frequency offset from direct stamps; velocity damping alone cannot.
 float height=(state.x+dt*velocity)*exp(-0.048009602561*dt);
 for(int i=0;i<${MAX_INPUTS};i++){
  if(i>=inputCount)break;
  vec2 a=segments[i].xy*${SPAN}.,b=segments[i].zw*${SPAN}.,point=vUv*${SPAN}.,path=b-a;
  float t=clamp(dot(point-a,path)/max(dot(path,path),1e-10),0.,1.);
  float distance=length(point-a-path*t),radius=parameters[i].x,amplitude=min(parameters[i].y,depth*.25);
  // The complete frame path is a finite raised-cosine depression. Clicks are
  // positive bumps, as in the reference; no old-position refill cancels a wake.
  if(distance<radius)height+=(parameters[i].z>.5?1.:-1.)*amplitude*(.5+.5*cos(3.14159265359*distance/radius));
 }
 color=vec4(height,velocity,0.,1.);
}`;
const MASK=`precision highp float;in vec2 vUv;out vec4 color;${TERRAIN}
void main(){color=vec4(depthAt(vUv)>0.?texture(stateMap,vUv).rg:vec2(0.),0.,1.);}`;
const ADVECTION=`precision highp float;in vec2 vUv;out vec4 color;${TERRAIN}
uniform sampler2D currentMap;
uniform float dt,flowStrength;
void gather(vec2 uv,float weight,inout vec2 value,inout float total){
 // Require wet orthogonal neighbours as well as a wet diagonal source; a
 // bilinear footprint must not cut the corner of a dry sand or object cell.
 if(depthAt(uv)<=0.||depthAt(vec2(uv.x,vUv.y))<=0.||depthAt(vec2(vUv.x,uv.y))<=0.)return;
 value+=texture(stateMap,uv).rg*weight;total+=weight;
}
void main(){
 float depth=depthAt(vUv);
 if(depth==0.){color=vec4(0.,0.,0.,1.);return;}
 vec2 state=texture(stateMap,vUv).rg;
 vec2 velocity=texture(currentMap,vUv).rg*flowStrength*${MAX_CURRENT_SPEED}*smoothstep(.008,.16,depth);
 vec2 back=clamp(vUv-clamp(velocity*dt,-CELL*.45,CELL*.45),CELL*.5,1.-CELL*.5);
 if(depthAt(back)<=0.){color=vec4(state,0.,1.);return;}
 // State is nearest-filtered for the finite-volume solver, so reconstruct
 // both eta and eta_t explicitly and renormalize only connected wet samples.
 vec2 grid=back/CELL-.5,base=(floor(grid)+.5)*CELL,f=fract(grid),value=vec2(0.);
 float total=0.;
 gather(base,(1.-f.x)*(1.-f.y),value,total);
 gather(base+vec2(CELL.x,0.),f.x*(1.-f.y),value,total);
 gather(base+vec2(0.,CELL.y),(1.-f.x)*f.y,value,total);
 gather(base+CELL,f.x*f.y,value,total);
 color=vec4(total>0.?value/total:state,0.,1.);
}`;
const SURFACE=`precision highp float;in vec2 vUv;out vec4 color;${TERRAIN}
float neighbour(vec2 uv,float centre){return depthAt(uv)>0.?texture(stateMap,uv).r:centre;}
void main(){
 if(depthAt(vUv)==0.){color=vec4(0.,0.,0.,1.);return;}
 float h=texture(stateMap,vUv).r;
 float l=neighbour(vUv-vec2(CELL.x,0.),h),r=neighbour(vUv+vec2(CELL.x,0.),h);
 float b=neighbour(vUv-vec2(0.,CELL.y),h),t=neighbour(vUv+vec2(0.,CELL.y),h);
 color=vec4(h,(r-l)/${2*DX},(t-b)/${2*DX},1.);
}`;

export function createCoastalWaves(renderer,terrainMap,currentMap=null){
 let current=0,accumulator=0,active=false,version=0,surfaceVersion=-1,lastLevel=0,disposed=false;
 let steps=0,inputDeltas=0,clearCount=0,advectionPasses=0,lastFlowStrength=0;
 const geometry=new PlaneGeometry(2,2),scene=new Scene(),camera=new OrthographicCamera(-1,1,1,-1,0,1);
 const segments=Array.from({length:MAX_INPUTS},()=>new Vector4()),parameters=Array.from({length:MAX_INPUTS},()=>new Vector4());
 const shared={stateMap:{value:null},terrainMap:{value:terrainMap},level:{value:0}};
 const simUniforms={...shared,dt:{value:DT},segments:{value:segments},parameters:{value:parameters},inputCount:{value:0}};
 const material=(fragmentShader,uniforms)=>new ShaderMaterial({glslVersion:GLSL3,vertexShader:VERTEX,fragmentShader,uniforms,depthTest:false,depthWrite:false});
 const simMaterial=material(SIM,simUniforms),maskMaterial=material(MASK,shared),surfaceMaterial=material(SURFACE,shared);
 const advectionUniforms={...shared,currentMap:{value:currentMap},dt:{value:0},flowStrength:{value:0}};
 const advectionMaterial=currentMap?material(ADVECTION,advectionUniforms):null;
 const quad=new Mesh(geometry,simMaterial);scene.add(quad);
 const target=filter=>new WebGLRenderTarget(N,N,{type:FloatType,format:RGBAFormat,minFilter:filter,magFilter:filter,depthBuffer:false,stencilBuffer:false});
 const targets=[target(NearestFilter),target(NearestFilter)],surface=target(LinearFilter);
 const terrainData=terrainMap.image?.data;let minBed=0;
 if(terrainData)for(let i=0;i<terrainData.length;i+=4)minBed=Math.min(minBed,terrainData[i]);
 function render(material,destination){quad.material=material;renderer.setRenderTarget(destination);renderer.render(scene,camera);}
 function clear(){
  const oldTarget=renderer.getRenderTarget(),oldColor=renderer.getClearColor(new Color()),oldAlpha=renderer.getClearAlpha();
  try{renderer.setClearColor(0,0);for(const t of targets){renderer.setRenderTarget(t);renderer.clear(true,false,false);}}
  finally{renderer.setRenderTarget(oldTarget);renderer.setClearColor(oldColor,oldAlpha);}
  current=0;accumulator=0;active=false;version++;clearCount++;
 }
 function cancelInputs(){accumulator=0;}
 function step({dt,level,motion=null,taps=[],animate=true,flowStrength=0}){
  if(disposed)return;
  if(!animate){cancelInputs();return;}
  lastLevel=level;shared.level.value=level;
  const pieces=[];
  if(motion&&(motion.from[0]!==motion.to[0]||motion.from[1]!==motion.to[1]))pieces.push({...motion,tap:false});
  for(const tap of taps)pieces.push({...tap,from:tap.at,to:tap.at,tap:true});
  if(pieces.length)active=true;
  // Input is rendered in this frame even if no physics tick is due. Keeping
  // only a fractional time remainder prevents low-frame-rate gesture queues.
  accumulator+=Math.min(.05,Math.max(0,dt));
  const count=Math.min(6,Math.floor((accumulator+1e-10)/DT));accumulator-=count*DT;
  if(!active||count===0&&!pieces.length)return;
  const oldTarget=renderer.getRenderTarget();
  try{
   lastFlowStrength=currentMap&&Number.isFinite(flowStrength)?Math.max(-1,Math.min(1,flowStrength)):0;
   if(advectionMaterial&&count>0&&Math.abs(lastFlowStrength)>1e-7){
    // Transport once per rendered frame, over exactly the time advanced by
    // the fixed solver ticks. The authored tide current is not a new flow solve.
    advectionUniforms.dt.value=count*DT;advectionUniforms.flowStrength.value=lastFlowStrength;
    shared.stateMap.value=targets[current].texture;render(advectionMaterial,targets[1-current]);current=1-current;advectionPasses++;
   }
   for(let tick=0;tick<Math.max(1,count);tick++){
    const frameInput=tick===0?pieces:[];
    inputDeltas+=frameInput.length;
    // More than eight simultaneous clicks take another displacement-only pass,
    // never another elapsed wave tick. Ordinary pointer frames use one input.
    for(let start=0;start<Math.max(1,frameInput.length);start+=MAX_INPUTS){
     const batch=frameInput.slice(start,start+MAX_INPUTS);simUniforms.inputCount.value=batch.length;simUniforms.dt.value=start===0&&count>0?DT:0;
     batch.forEach((p,i)=>{segments[i].set(...p.from,...p.to);parameters[i].set(p.radius??.035,p.strength??(p.tap ? .004 : .003),p.tap?1:0,0);});
     shared.stateMap.value=targets[current].texture;render(simMaterial,targets[1-current]);current=1-current;
    }
    if(count>0)steps++;
   }
   version++;
  }finally{renderer.setRenderTarget(oldTarget);}
 }
 function remask(level){
  if(disposed)return;lastLevel=level;shared.level.value=level;
  if(active){const old=renderer.getRenderTarget();try{shared.stateMap.value=targets[current].texture;render(maskMaterial,targets[1-current]);current=1-current;}finally{renderer.setRenderTarget(old);}}
  version++;
 }
 function surfaceTexture(){
  if(surfaceVersion!==version){const old=renderer.getRenderTarget();try{shared.stateMap.value=targets[current].texture;render(surfaceMaterial,surface);surfaceVersion=version;}finally{renderer.setRenderTarget(old);}}
  return surface.texture;
 }
 function read(target,u,v){
  const x=Math.max(0,Math.min(N-1,Math.floor(u*N))),y=Math.max(0,Math.min(N-1,Math.floor(v*N))),data=new Float32Array(4);
  renderer.readRenderTargetPixels(target,x,y,1,1,data);return {data,cellUV:[(x+.5)/N,(y+.5)/N]};
 }
 const diagnostics={model:'reference-authored depth-dependent face flux',resolution:N,spanMetres:SPAN,fixedStepSeconds:DT,heightUnit:'m',velocityUnit:'m/s',gradientUnit:'m/m',
  // Direct touch changes volume, matching the reference visual response.
  dryBoundary:'no flux; finite touch stamps clipped by wet cells',
  get steps(){return steps;},get inputDeltas(){return inputDeltas;},get clears(){return clearCount;},
  get advectionPasses(){return advectionPasses;},get flowStrength(){return lastFlowStrength;},
  get pendingSeconds(){return 0;},get level(){return lastLevel;},
  get maxDepth(){return Math.max(0,lastLevel-minBed);},get maxCFL(){return (coastalWaveSpeed(Math.max(0,lastLevel-minBed))*DT/DX)**2;},
 };
 clear();
 // Warm real draws while the scene is loading, including the transport variant.
 // Shader compilation or first-use setup must not interrupt the first gesture.
 const initialTarget=renderer.getRenderTarget();
 try{
  shared.stateMap.value=targets[0].texture;simUniforms.dt.value=0;
  for(const material of [simMaterial,maskMaterial,advectionMaterial])if(material)render(material,targets[1]);
  render(surfaceMaterial,surface);
 }finally{
  simUniforms.dt.value=DT;renderer.setRenderTarget(initialTarget);clear();
 }
 surfaceVersion=version;
 return {
  get texture(){return targets[current].texture;},get surfaceTexture(){return surfaceTexture();},get active(){return active;},resolution:N,
  step,clear,cancelInputs,remask,diagnostics,
  readPixel(u,v){return Array.from(read(targets[current],u,v).data.slice(0,2));},
  // Manual QA only: Float32 targets permit signed SI readback without 8-bit
  // encoding loss. This synchronizes the GPU, so never call it each frame.
  probe(points){surfaceTexture();return points.map(([u,v])=>{const state=read(targets[current],u,v),s=read(surface,u,v);return {uv:[u,v],cellUV:state.cellUV,height:state.data[0],velocity:state.data[1],gradient:Array.from(s.data.slice(1,3))};});},
  dispose(){if(disposed)return;disposed=true;for(const t of [...targets,surface])t.dispose();for(const m of [simMaterial,maskMaterial,surfaceMaterial,advectionMaterial])m?.dispose();geometry.dispose();},
 };
}
