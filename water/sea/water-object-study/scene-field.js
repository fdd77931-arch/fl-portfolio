import {WIND_GLSL} from './wind.js';
import {OBJECT_GLSL} from './object-field.js';
// Smooth sediment deposition: centimetre-scale forms, not repeated ripple stripes.
export function bedRelief(x,z){
 return .018*Math.sin(x*4.1+z*.7)*Math.sin(z*3.6-x*.45)+.007*Math.sin(x*8.2+z*3.1)*Math.cos(z*6.3);
}
export function floorHeight(x,z){
  const edge= .98+.10*Math.sin(z*2.7+.5);
  return bedRelief(x,z)-.26-.20/(1+Math.exp((x+.35)*5))+.38/(1+Math.exp(-(x-edge)*4))-.055*Math.exp(-((x+.35)**2/.8+z*z/.9));
}
export function terrainHeight(x,z,object){return Math.max(floorHeight(x,z),object.heightAt(x,z));}
export const field=`
uniform sampler2D stateMap,causticMap,surfaceMap,sandColor,sandNormal,sandArm,skyMap;
uniform float seconds,level,aspect;
uniform vec3 lightDirection,sunIrradiance,diffuseSH[9];
uniform float skyExposure;
uniform mat3 skyRotation;
uniform int diagnostic;
const float SPAN=4.;
float bedRelief(vec2 p){return .018*sin(p.x*4.1+p.y*.7)*sin(p.y*3.6-p.x*.45)+.007*sin(p.x*8.2+p.y*3.1)*cos(p.y*6.3);}
float floorHeight(vec2 p){float edge= .98+.10*sin(p.y*2.7+.5);return bedRelief(p)-.26-.20/(1.+exp((p.x+.35)*5.))+.38/(1.+exp(-(p.x-edge)*4.))-.055*exp(-((p.x+.35)*(p.x+.35)/.8+p.y*p.y/.9));}
${OBJECT_GLSL}
float sceneHeight(vec2 p){return max(floorHeight(p),objectHeight(p));}
vec2 mapScene(vec3 p){float f=floorHeight(p.xz),h=objectHeight(p.xz);return vec2(p.y-max(f,h),h>f?1.:0.);}
vec3 normalAt(vec3 p){const float e=.0006;return normalize(vec3(sceneHeight(p.xz-vec2(e,0))-sceneHeight(p.xz+vec2(e,0)),2.*e,sceneHeight(p.xz-vec2(0,e))-sceneHeight(p.xz+vec2(0,e))));}
float traceFloor(vec3 origin,vec3 ray,float farLimit){float t=.0001;for(int i=0;i<72;i++){if(t>farLimit)return farLimit+1.;float d=(origin.y+ray.y*t-floorHeight(origin.xz+ray.xz*t))*.78;if(d<.00015)return t;t+=max(.0001,d*.85);}return farLimit+1.;}
float trace(vec3 origin,vec3 ray,float farLimit){float f=traceFloor(origin,ray,farLimit);float o=traceObject(origin,ray,min(f,farLimit));return min(f,o);}
float shadow(vec3 p,vec3 ray,float limit){return limit<.0001||trace(p,ray,limit)>limit?1.:0.;}
${WIND_GLSL}
float shoreMask(vec2 p){return smoothstep(.002,.04,level-sceneHeight(p));}
vec3 calculateSea(vec2 p){
 vec3 ambient=diagnostic==3?vec3(0.):windAt(p);
 float h=ambient.x;vec2 g=ambient.yz;
 vec2 uv=p/SPAN+.5,e=vec2(1./384.,0.);
 h+=texture2D(stateMap,uv).r*.32;
 g+=vec2(texture2D(stateMap,uv+e).r-texture2D(stateMap,uv-e).r,texture2D(stateMap,uv+e.yx).r-texture2D(stateMap,uv-e.yx).r)*(.32*384./(2.*SPAN));
 float mask=shoreMask(p);
 const float d=.001;
 vec2 maskGradient=vec2(shoreMask(p+vec2(d,0))-shoreMask(p-vec2(d,0)),shoreMask(p+vec2(0,d))-shoreMask(p-vec2(0,d)))/(2.*d);
 return vec3(h*mask,g*mask+h*maskGradient);
}
vec3 sea(vec2 p){return texture2D(surfaceMap,p/SPAN+.5).rgb;}
vec3 seaNormal(vec2 p){vec3 s=sea(p);return normalize(vec3(-s.y,1.,-s.z));}
// One radiance environment for water reflections and diffuse surface illumination.
const vec3 EXTINCTION=vec3(.65,.15,.085);

vec3 transmission(float distance){return exp(-EXTINCTION*max(distance,0.));}
vec3 sky(vec3 direction){
 vec3 d=skyRotation*direction;
 vec2 uv=vec2(atan(d.z,d.x)/6.2831853+.5,asin(clamp(d.y,-1.,1.))/3.14159265+.5);
 return texture2D(skyMap,uv).rgb*skyExposure;
}
vec3 skyDiffuse(vec3 direction){
 vec3 d=skyRotation*direction;float x=d.x,y=d.y,z=d.z;
 return max(vec3(0.),diffuseSH[0]*.28209479+diffuseSH[1]*(.48860251*y)+diffuseSH[2]*(.48860251*z)+diffuseSH[3]*(.48860251*x)+diffuseSH[4]*(1.09254843*x*y)+diffuseSH[5]*(1.09254843*y*z)+diffuseSH[6]*(.315391565*(3.*z*z-1.))+diffuseSH[7]*(1.09254843*x*z)+diffuseSH[8]*(.546274215*(x*x-y*y)));
}
vec3 materialNormal(vec3 p,vec3 n,float stone){
 if(diagnostic==2)return n;
 if(stone<.5){vec3 t=texture2D(sandNormal,p.xz*2.).rgb*2.-1.;return normalize(n+vec3(t.x,0.,t.y)*.26);}
 vec3 scanned=normalize(texture2D(objectNormalMask,objectUV(p.xz)).rgb*2.-1.);
 return dot(scanned,n)>.1?scanned:n;
}
vec3 shade(vec3 p,bool under,vec3 view){
 vec3 geometricNormal=normalAt(p),n=geometricNormal;
 float stone=mapScene(p).y;
 vec4 measured=texture2D(objectAppearance,objectUV(p.xz));
 vec3 tex=stone>.5?measured.rgb:texture2D(sandColor,p.xz*2.).rgb;
 vec3 arm=stone>.5?vec3(1.,measured.a,0.):texture2D(sandArm,p.xz*2.).rgb;
 // Keep the scan's registered base colour; the existing pale sand art direction stays.
 if(stone<.5){float luminance=dot(tex,vec3(.2126,.7152,.0722));tex=vec3(.86,.84,.77)*(.88+luminance*.35);}
 if(diagnostic==2){tex=vec3(.78,.76,.70);arm=vec3(1.,.8,0.);}
 n=materialNormal(p,n,stone);
 float localWater=level+sea(p.xz).x;
 float wet=1.-smoothstep(localWater+.002,localWater+.025,p.y);
 vec3 albedo=pow(tex,vec3(2.2))*mix(vec3(1.08,1.10,1.11),vec3(1.),stone);
 albedo*=1.-wet*mix(.14,.23,stone);
 vec3 lightRay=under?-refract(-lightDirection,vec3(0,1,0),1./1.333):lightDirection;
 float depth=max(level-p.y,0.);
 vec3 shadowOrigin=p+geometricNormal*.002;
 float inWater=max(0.,(level-shadowOrigin.y)/lightRay.y);
 float visibility=shadow(shadowOrigin,lightRay,under?inWater:1.2);
 // Each segment ends at the interface; never trace the water direction in air.
 if(under){vec3 entry=shadowOrigin+lightRay*inWater;visibility*=shadow(entry+vec3(0,.002,0),lightDirection,1.2);}
 float ao=1.;for(int i=1;i<=5;i++){float d=float(i)*.018;ao-=max(0.,d-mapScene(p+geometricNormal*d).x)*(2./float(i));}
 ao=clamp(ao,.35,1.)*mix(.75,1.,arm.r);
 float caustic=under&&diagnostic!=1?texture2D(causticMap,p.xz/SPAN+.5).r:1.;
 caustic=mix(1.,clamp(caustic,0.,3.),.65*smoothstep(.005,.06,depth));
 vec3 ambient=skyDiffuse(n)*ao;
 if(under)ambient*=transmission(depth*1.35)*.98;
 vec3 direct=sunIrradiance*visibility*(under?transmission(depth/max(lightRay.y,.4))*.98:vec3(1.));
 float nl=max(dot(n,lightRay),0.),nv=max(dot(n,view),.001);
 vec3 halfRay=normalize(lightRay+view);
 float nh=max(dot(n,halfRay),0.),vh=max(dot(view,halfRay),0.);
 // Water supplies the smooth interface. Submerged stone retains its measured roughness.
 float rough=clamp(arm.g,.45,1.)*(under?1.:mix(1.,.82,wet)),a2=pow(rough,4.);
 float D=a2/(3.14159*pow(nh*nh*(a2-1.)+1.,2.));
 float k=pow(rough+1.,2.)/8.,G=nv/(nv*(1.-k)+k)*nl/(nl*(1.-k)+k);
 float f0=under?.009:mix(.035,.021,wet),F=f0+(1.-f0)*pow(1.-vh,5.);
 float spec=D*G*F/max(4.*nl*nv,.001);
 vec3 result=albedo*(ambient+direct*nl*caustic/3.14159)+direct*nl*spec*caustic;
 // Wet exposed stone/sand sees the same sky as the surrounding water.
 if(!under)result+=sky(reflect(-view,n))*(f0+(max(1.-rough,f0)-f0)*pow(1.-nv,5.))*(1.-rough)*ao;
 return result;
}
`;
