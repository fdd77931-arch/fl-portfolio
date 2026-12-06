// Art-directed removal of the captured solar halo for water reflections only.
// Input is linear RGBA in HDRLoader's top-down equirectangular row order.
// This does not recalibrate the sun or replace the diffuse-light environment.
export function createReflectionSource(data,width,height,sunDirection){
 const clean=new Float32Array(data),length=Math.hypot(sunDirection.x,sunDirection.y,sunDirection.z);
 if(!length)return clean;
 const s=[sunDirection.x/length,sunDirection.y/length,sunDirection.z/length];
 const u=Math.abs(s[1])<.99?[s[2],0,-s[0]]:[-s[1],s[0],0],uLength=Math.hypot(...u);
 for(let i=0;i<3;i++)u[i]/=uLength;
 const v=[s[1]*u[2]-s[2]*u[1],s[2]*u[0]-s[0]*u[2],s[0]*u[1]-s[1]*u[0]];
 const degree=Math.PI/180,ring=[],patch=[],outerCos=Math.cos(18*degree);
 for(let y=0;y<height;y++){
  const theta=Math.PI*(y+.5)/height,st=Math.sin(theta),ct=Math.cos(theta);
  const weight=2*Math.PI/width*(Math.cos(Math.PI*y/height)-Math.cos(Math.PI*(y+1)/height));
  for(let x=0;x<width;x++){
   const phi=2*Math.PI*((x+.5)/width-.5),d=[st*Math.cos(phi),ct,st*Math.sin(phi)];
   const alignment=d[0]*s[0]+d[1]*s[1]+d[2]*s[2];
   if(alignment<outerCos)continue;
   const angle=Math.acos(Math.min(1,alignment));
   const basis=[1,Math.atan2(d[0]*u[0]+d[1]*u[1]+d[2]*u[2],alignment),Math.atan2(d[0]*v[0]+d[1]*v[1]+d[2]*v[2],alignment)];
   const index=(y*width+x)*4;
   if(angle<10*degree)patch.push({index,angle,basis});
   if(angle>=12*degree){
    const rgb=[data[index],data[index+1],data[index+2]],luma=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    ring.push({basis,weight,rgb,luma});
   }
  }
 }
 const samples=ring.sort((a,b)=>a.luma-b.luma).slice(0,Math.floor(ring.length*.8));
 if(samples.length<24)return clean;
 // Fit one local angular plane per channel, with solid-angle weighted samples.
 const fit=Array.from({length:3},()=>Array(6).fill(0));
 for(const {basis,weight,rgb} of samples)for(let i=0;i<3;i++){
  for(let j=0;j<3;j++)fit[i][j]+=weight*basis[i]*basis[j];
  for(let c=0;c<3;c++)fit[i][c+3]+=weight*basis[i]*rgb[c];
 }
 for(let k=0;k<3;k++){
  let pivot=k;for(let i=k+1;i<3;i++)if(Math.abs(fit[i][k])>Math.abs(fit[pivot][k]))pivot=i;
  if(Math.abs(fit[pivot][k])<1e-10)return clean;
  [fit[k],fit[pivot]]=[fit[pivot],fit[k]];
  const scale=fit[k][k];for(let j=k;j<6;j++)fit[k][j]/=scale;
  for(let i=0;i<3;i++)if(i!==k){const factor=fit[i][k];for(let j=k;j<6;j++)fit[i][j]-=factor*fit[k][j];}
 }
 for(const {index,angle,basis} of patch){
  const t=Math.max(0,(angle-3*degree)/(7*degree)),mask=1-t*t*(3-2*t);
  for(let c=0;c<3;c++){
   const baseline=Math.max(0,fit[0][c+3]+fit[1][c+3]*basis[1]+fit[2][c+3]*basis[2]);
   clean[index+c]=data[index+c]-mask*Math.max(0,data[index+c]-baseline);
  }
 }
 return clean;
}
