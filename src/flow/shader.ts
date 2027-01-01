// The texture of the brand: silk that never stops moving. A field is bent a
// few times by itself, then lit from one side so the folds show, and combed
// with fine threads that follow the bends.
export const tones = {
  // Colours from the shadow of a fold to its light.
  rose: ['#b80f56', '#f3428f', '#ff8fb4', '#ffe1e6'],
  dawn: ['#e4265f', '#ff6f61', '#ffab8a', '#fff0e2'],
  deep: ['#2c0418', '#7d0c3f', '#e0317c', '#ff9fbd'],
  mist: ['#ffc2d5', '#ffdce5', '#ffeef0', '#ffffff'],
} as const
export type Tone = keyof typeof tones

export const vertex = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
export const fragment = `#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform vec2 size;uniform float time,seed,zoom;uniform vec3 a,b,c,d;uniform vec3 touch;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
vec2 bend(vec2 p){
  float t=time*.11;
  p+=vec2(seed*3.7,seed*1.9);
  for(float i=1.;i<4.;i++){
    p.x+=.52/i*sin(i*1.35*p.y+t*(1.+.3*i)+seed*i);
    p.y+=.46/i*cos(i*1.15*p.x-t*(1.2+.2*i)+seed*2.);
  }
  return p;}
float cloth(vec2 q){
  float n=noise(q*.9+time*.03);
  return sin(q.x*1.15+q.y*1.7+n*2.4)*.5+.5;}
void main(){
  vec2 uv=gl_FragCoord.xy/size,p=(uv-.5)*vec2(size.x/size.y,1.)*zoom;
  vec2 m=(touch.xy-.5)*vec2(size.x/size.y,1.)*zoom;
  float near=exp(-dot(p-m,p-m)*2.2)*touch.z;
  p+=normalize(p-m+.0001)*near*-.22;
  // The slope comes from the neighbouring pixels, so the bends are only
  // worked out once.
  vec2 q=bend(p);
  float h=cloth(q);
  vec2 g=vec2(dFdx(h),dFdy(h))*size.y/zoom;
  float light=clamp(.5+dot(g,normalize(vec2(-.75,.66)))*.4,0.,1.);
  float v=clamp(h*.5+light*.7-.12+near*.12,0.,1.);
  vec3 col=mix(a,b,smoothstep(0.,.42,v));
  col=mix(col,c,smoothstep(.42,.72,v));
  col=mix(col,d,smoothstep(.7,.98,v));
  // Threads: bright where the cloth is lit, dark in its shade, and gone here
  // and there so that they never look like a pattern.
  float w=(q.x*.62-q.y*.9)*24.;
  float thread=abs(fract(w)-.5)*2.;
  float some=mix(.4,1.,smoothstep(.3,.7,noise(q*1.3+seed*5.)));
  col+=(d-col)*(1.-smoothstep(0.,.5,thread))*.34*some*smoothstep(.35,.85,light);
  col+=(a-col)*(1.-smoothstep(0.,.5,thread))*.3*some*smoothstep(.55,.12,light);
  col+=(hash(gl_FragCoord.xy+seed)-.5)*.035;
  gl_FragColor=vec4(col,1.);
}`
