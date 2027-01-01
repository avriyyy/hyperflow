const reveal = (field: string) => `float threshold=${field};o=mix(texture(a,uv),texture(b,uv),mask(threshold));`
const pattern = (body: string) => `
float mask(float f){float s=max(q.y,.001);return smoothstep(f-s,f+s,mix(-s,1.+s,v.x));}
float edge(vec2 p,vec2 d){return .5+dot(p-.5,d)/max(.001,abs(d.x)+abs(d.y));}
vec4 get(sampler2D tex,vec2 p){return texture(tex,clamp(p,0.,1.));}
void main(){if(v.x<=0.){o=texture(a,uv);return;}if(v.x>=1.){o=texture(b,uv);return;}
vec2 d=turn(q.x)*vec2(1,0),way=v.yz,p=uv,m=uv-.5;
float t=v.x,e=sin(t*3.141593); ${body}}`
export const transitionShaders: Record<string, string> = {
  feather: pattern(reveal('edge(p,d)')),
  split: pattern(reveal('2.*abs(edge(p,d)-.5)')),
  barnDoors: pattern(`float h=dot(m,way);vec2 u=p-sign(h)*way*t*.5;o=abs(h)<t*.5?get(b,p):get(a,u);`),
  diamond: pattern(reveal('abs(m.x)+abs(m.y)')),
  checker: pattern(`vec2 x=p*vec2(12,8);float f=(fract(x.x)+fract(x.y))*.22+mod(dot(floor(x),vec2(1)),2.)*.56;${reveal('f')}`),
  mosaic: pattern(reveal('hash(ivec3(ivec2(floor(p*vec2(32,22))),5))')),
  waves: pattern(reveal('edge(p,d)*.78+.11+.11*sin(dot(m,vec2(-d.y,d.x))*25.)')),
  dip: pattern(`o=t<.5?mix(get(a,p),c1,t*2.):mix(c1,get(b,p),t*2.-1.);`),
  flash: pattern(`vec4 s=mix(get(a,p),get(b,p),smoothstep(.45,.58,t));o=vec4(1.-(1.-s.rgb)*(1.-c1.rgb*pow(e,10.)),1);`),
  filmStrip: pattern(`float f=edge(p,way),u=f+t*1.12;vec2 spot=p+way*t*1.12;
    o=u<1.?get(a,spot):u>1.12?get(b,spot-way*1.12):c1;`),
  cube: pattern(`float f=edge(p,way),g=1.-t,y=dot(m,vec2(-way.y,way.x));bool next=f>=g;
    float x=next?(f-g)/max(t,.001):f/max(g,.001);
    vec2 u=p+way*(x-f)+vec2(-way.y,way.x)*y*(next?(1.-t)*(1.-x):t*x)*.65;
    o=(next?get(b,u):get(a,u))*(1.-(next?1.-t:t)*.28);`),
  rippleCut: pattern(`float r=length(m);vec2 bend=m/max(.001,r)*sin(37.*r-10.*t)*e*.035;
    o=mix(get(a,p+bend),get(b,p-bend),mask(r*1.414214));`),
  shutter: pattern(`float f=max(abs(m.x)*.9+abs(m.y)*.52,abs(m.y));float r=abs(t*2.-1.)*.72;
    o=mix(c1,t<.5?get(a,p):get(b,p),1.-smoothstep(r-q.y-.001,r+q.y+.001,f));`),
}
