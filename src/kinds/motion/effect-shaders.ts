const paint = (body: string) => `void main(){vec4 s=texture(a,uv);vec3 k=un(s).rgb;${body}o=pre(k,s.a);}`
const warp = (body: string) => `void main(){vec2 p=local(),m=p-.5;${body}o=texture(a,back(p));}`
const noise = `
float noise(vec2 p,int seed){
  ivec2 i=ivec2(floor(p));vec2 f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(ivec3(i,seed)),hash(ivec3(i+ivec2(1,0),seed)),f.x),
    mix(hash(ivec3(i+ivec2(0,1),seed)),hash(ivec3(i+1,seed)),f.x),f.y);
}
`
const edge = `
float tone(vec2 p){return gray(un(texture(a,p)).rgb);}
float edges(vec2 p,vec2 e){
  return length(vec2(tone(p+vec2(e.x,0))-tone(p-vec2(e.x,0)),tone(p+vec2(0,e.y))-tone(p-vec2(0,e.y))));
}
`
const rim = `
float rim(vec2 e){
  float a0=0.;
  for(int i=0;i<12;i++){float t=float(i)*.523599;a0=max(a0,texture(a,uv+vec2(cos(t),sin(t))*e).a);}
  return a0;
}
`
export const effectShaders: Record<string, string> = {
  filmBurn: noise + paint(`vec2 p=local();float x=p.x+noise(p*vec2(2,6)+vec2(time*v.y,.4),1)*.25;
    float hot=1.-smoothstep(.12,.55,x+.20*sin(time*v.y));k=mix(k,mix(c1.rgb,vec3(1,.94,.67),hot*hot),hot*v.x);`),
  dust: paint(`vec2 p=local()*dim/v.y,i=floor(p);int t=int(floor(time*6.*v.z));
    float n=hash(ivec3(ivec2(i),t));vec2 center=vec2(hash(ivec3(ivec2(i),t+1)),hash(ivec3(ivec2(i),t+5)));
    float f=step(.85,n)*(1.-smoothstep(.06,.21,length((fract(p)-center)*vec2(.8,1.3))));k=mix(k,c1.rgb,f*v.x);`),
  scratches: paint(`vec2 p=local()*dim;int t=int(floor(time*4.*v.z));float x=p.x/v.y;
    float n=hash(ivec3(int(floor(x)),t,4));float line=1.-smoothstep(.4,1.2,abs(fract(x)-n)*v.y);
    k=mix(k,c1.rgb,line*smoothstep(-.3,.7,sin(p.y*.034+n*30.))*v.x);`),
  vhs: `void main(){vec2 p=local();float band=fract(time*.7*v.y);
    float d=(sin(p.y*240.+time*v.y*13.)*.006+exp(-abs(p.y-band)*100.)*.08)*v.x;
    vec4 s=texture(a,back(p+vec2(d,0))),r=texture(a,back(p+vec2(d+.025*v.x,0)));
    o=pre(mix(vec3(gray(un(s).rgb)),vec3(un(r).r,un(s).gb),1.-.4*v.x),s.a);}`,
  crt: `void main(){vec2 p=local(),d=p-.5;vec4 s=texture(a,back(p+d*dot(d,d)*v.x*.55));
    vec2 q=p*dim/v.y;vec3 grille=.75+.25*cos(q.x*6.283+vec3(0,2.094,4.188));
    o=vec4(s.rgb*mix(vec3(1),grille*(.81+.19*cos(q.y*6.283)),v.x),s.a);}`,
  dither: paint(`ivec2 p=ivec2(floor(local()*dim/v.y))&3;int x=p.x^p.y;
    float n=float(8*(x&1)+4*(p.y&1)+2*(x>>1)+(p.y>>1))/16.;
    float steps=max(1.,v.z-1.);k=mix(k,vec3(floor(gray(k)*steps+n)/steps),v.x);`),
  ripple: warp(`vec2 d=(p-vec2(v.w,.5))*dim;float r=length(d);
    p+=d/max(r,1.)*sin(r/v.y*6.28318-time*v.z*4.)*v.x/dim;`),
  turbulence: noise + warp(`vec2 q=p*dim/v.y+vec2(time*v.z*.7,0);
    vec2 d=vec2(noise(q,1),noise(q+12.,2))-.5;p+=d*2.*v.x/dim;`),
  lens: warp(`p=.5+m*(1.+v.x*dot(m,m)*4.)/v.y;`),
  tiltShift: `void main(){float h=abs(dot(local()-.5,turn(v.y)*vec2(0,1))+.5-v.z);
    float r=smoothstep(v.w*.5,v.w*.5+.24,h)*v.x;vec4 s=texture(a,uv);
    for(int i=0;i<12;i++){float t=float(i)*2.399963;s+=texture(a,uv+vec2(cos(t),sin(t))*sqrt(float(i+1)/12.)*r*px/size);}o=s/13.;}`,
  bokeh: `void main(){vec4 s=texture(a,uv);float sum=1.;
    for(int i=0;i<12;i++){float t=float(i)*6.283185/max(3.,floor(v.z+.5));
      float r=i<int(v.z)?1.:.5;vec4 q=texture(a,uv+vec2(cos(t),sin(t))*v.x*r*px/size);
      float w=1.+gray(un(q).rgb)*v.y*6.;s+=q*w;sum+=w;}o=s/sum;}`,
  halation: `void main(){vec4 s=texture(a,uv);float n=0.;
    for(int i=0;i<12;i++){float t=float(i)*2.399963;vec4 q=texture(a,uv+vec2(cos(t),sin(t))*sqrt(float(i+1)/12.)*v.x*px/size);
      n+=smoothstep(v.z,min(1.001,v.z+.25),gray(un(q).rgb))*q.a;}
    float m=max(0.,n/12.-.6*gray(un(s).rgb))*v.y;float alpha=s.a+m*(1.-s.a);
    o=pre(un(s).rgb+c1.rgb*m,alpha);}`,
  lensFlare: paint(`vec2 p=local(),a0=v.yz,d=p-a0;float r=length(d);
    float star=exp(-r*17.)*.8+exp(-abs(d.y)*120.-abs(d.x)*9.)*.48;
    for(int i=1;i<5;i++){float t=float(i)*.38;float h=distance(p,mix(a0,1.-a0,t));
      star+=exp(-abs(h-(.018+.024*t))*58.)*.12;}
    k=1.-(1.-k)*(1.-clamp(star*c1.rgb*v.x,0.,1.));`),
  gradientMap: paint(`float g=gray(k),m=clamp(v.y,.01,.99);
    vec3 mid=(c1.rgb+c2.rgb)*.42+vec3(.06,.03,.09);
    k=mix(k,g<m?mix(c1.rgb,mid,g/m):mix(mid,c2.rgb,(g-m)/(1.-m)),v.x);`),
  splitTone: paint(`float g=gray(k),m=smoothstep(v.z-.35,v.z+.35,g);
    k+=mix((c1.rgb-gray(c1.rgb))*v.x,(c2.rgb-gray(c2.rgb))*v.y,m)*.65;`),
  curves: paint(`k+=sin(k*3.141593)*(v.x*pow(1.-k,vec3(3))+v.y*(1.-abs(2.*k-1.))+v.z*pow(k,vec3(3)));`),
  monoMix: paint(`k=mix(k,vec3(dot(k,v.xyz)),v.w);`),
  longShadow: `void main(){vec4 s=texture(a,uv);float m=0.;vec2 d=turn(v.y)*vec2(v.x*px,0)/size;
    for(int i=1;i<=24;i++)m=max(m,texture(a,uv-d*float(i)/24.).a);
    o=s+pre(c1.rgb,m*c1.a)*(1.-s.a);}`,
  sticker: rim + `void main(){vec4 s=texture(a,uv);vec2 e=v.x*px/size;
    vec4 m=pre(c1.rgb,rim(e)*c1.a),r=pre(c2.rgb,rim(e*1.28)*c2.a);
    o=s+(m+r*(1.-m.a))*(1.-s.a);}`,
  emboss: edge + paint(`vec2 d=turn(v.y)*vec2(v.x*px,0)/size;k=mix(k,vec3(.5+tone(uv+d)-tone(uv-d)),v.z);`),
  edges: edge + paint(`k=mix(k,c1.rgb*clamp(edges(uv,v.y*px/size)*2.,0.,1.),v.x);`),
  strobe: paint(`float h=fract(time*v.y);k=mix(k,c1.rgb,(1.-smoothstep(v.z*.8,max(.001,v.z),h))*v.x);`),
  echo: `void main(){vec2 d=turn(v.y)*vec2(v.x*px,0)/size;vec4 s=texture(a,uv);
    for(int i=1;i<=5;i++){vec4 r=texture(a,uv+d*float(i)/3.)*pow(v.z,float(i));s+=r*(1.-s.a);}
    o=s;}`,
  cameraShake: warp(`int t=int(floor(time*12.*v.y));int seed=int(v.z);
    vec2 d=vec2(hash(ivec3(t,seed,1)),hash(ivec3(t,seed,2)))-.5;
    p=.5+turn(d.x*v.x*.14)*(m*dim)/dim+d*v.x/dim;`),
  rgbSplit: `void main(){vec2 d=turn(v.y)*vec2(v.x*px,0);vec4 s=texture(a,uv+d/size);
    vec4 g=texture(a,uv+turn(120.)*d/size),b=texture(a,uv+turn(240.)*d/size);
    o=vec4(s.r,g.g,b.b,max(s.a,max(g.a,b.a)));}`,}
