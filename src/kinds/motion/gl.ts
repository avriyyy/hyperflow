import { effectShaders } from './effect-shaders'
import { transitionShaders } from './transition-shaders'
import type { Plan } from './scenes'
import type { EffectNow } from './layout'
import type { Lut } from './schema'

// Effects as small fragment shaders over one picture. Colours are premultiplied
// everywhere, and the first row of a texture is the top of the picture.
const head = `#version 300 es
precision highp float;precision highp int;precision highp sampler3D;
in vec2 uv;out vec4 o;
uniform sampler2D a,b;uniform sampler3D cube;
uniform vec2 size,dim;uniform vec4 box,v,q,c1,c2;uniform float px,frame,time;
vec4 un(vec4 c){return c.a>0.?vec4(c.rgb/c.a,c.a):vec4(0);}
vec4 pre(vec3 c,float k){return vec4(clamp(c,0.,1.)*k,k);}
float gray(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float hash(ivec3 p){uvec3 k=uvec3(p)*uvec3(1597334677u,3812015801u,2798796415u);uint n=(k.x^k.y^k.z)*1597334677u;n^=n>>15;n*=2246822519u;n^=n>>13;return float(n>>8)/16777216.;}
vec2 local(){return (uv-box.xy)/box.zw;}
vec2 back(vec2 m){return m*box.zw+box.xy;}
mat2 turn(float d){float r=radians(d);return mat2(cos(r),sin(r),-sin(r),cos(r));}
`
const colour = (body: string) => `void main(){vec4 s=texture(a,uv),c=un(s);vec3 k=c.rgb;${body}o=pre(k,s.a);}`
// v and q hold the amounts, c1 and c2 the colours, in the order of the catalogue.
const shaders: Record<string, string> = {
  ...effectShaders,
  copy: `void main(){o=texture(a,uv);}`,
  gauss: `void main(){float s=v.z;int n=int(ceil(s*2.6));vec4 t=vec4(0);float w=0.;for(int i=-n;i<=n;i++){float e=exp(-.5*float(i*i)/(s*s));t+=texture(a,uv+float(i)*v.xy)*e;w+=e;}o=t/w;}`,
  directionalBlur: `void main(){vec2 d=turn(v.y)*vec2(v.x*px,0)/size;vec4 t=vec4(0);for(int i=0;i<64;i++)t+=texture(a,uv+d*((float(i)+.5)/64.-.5));o=t/64.;}`,
  zoomBlur: `void main(){vec2 c=back(v.yz),d=(c-uv)*v.x;vec4 t=vec4(0);for(int i=0;i<48;i++)t+=texture(a,uv+d*(float(i)+.5)/48.);o=t/48.;}`,
  sharpen: `void main(){vec2 e=px/size;vec4 s=texture(a,uv);vec4 m=(texture(a,uv+vec2(e.x,0))+texture(a,uv-vec2(e.x,0))+texture(a,uv+vec2(0,e.y))+texture(a,uv-vec2(0,e.y)))/4.;o=vec4(clamp(s.rgb+(s.rgb-m.rgb)*v.x*2.,0.,s.a),s.a);}`,
  brightness: colour(`k*=v.x;`),
  contrast: colour(`k=(k-.5)*v.x+.5;`),
  saturation: colour(`k=mix(vec3(gray(k)),k,v.x);`),
  hue: colour(
    `float r=radians(v.x),x=cos(r),y=sin(r);k=mat3(.213+x*.787-y*.213,.213-x*.213+y*.143,.213-x*.213-y*.787,.715-x*.715-y*.715,.715+x*.285+y*.14,.715-x*.715+y*.715,.072-x*.072+y*.928,.072-x*.072-y*.283,.072+x*.928+y*.072)*k;`,
  ),
  exposure: colour(`k*=exp2(v.x);`),
  temperature: colour(`k*=vec3(1.+.25*v.x,1.+.05*v.x,1.-.25*v.x);`),
  tint: colour(`k=mix(k,c1.rgb,v.x);`),
  duotone: colour(`k=mix(k,mix(c1.rgb,c2.rgb,gray(k)),v.x);`),
  grayscale: colour(`k=mix(k,vec3(gray(k)),v.x);`),
  invert: colour(`k=mix(k,1.-k,v.x);`),
  posterize: colour(`float n=floor(v.x+.5)-1.;k=floor(k*n+.5)/n;`),
  lut: colour(`k=mix(k,texture(cube,clamp(k,0.,1.)*(v.y-1.)/v.y+.5/v.y).rgb,v.x);`),
  chromaKey: `void main(){vec4 s=texture(a,uv),c=un(s);vec3 k=c1.rgb;vec2 u=vec2(dot(c.rgb,vec3(-.1146,-.3854,.5)),dot(c.rgb,vec3(.5,-.4542,-.0458))),w=vec2(dot(k,vec3(-.1146,-.3854,.5)),dot(k,vec3(.5,-.4542,-.0458)));float d=distance(u,w),m=smoothstep(v.x,v.x+max(v.y,.001),d);float near=1.-smoothstep(v.x,v.x+.35,d);vec3 r=mix(c.rgb,vec3(gray(c.rgb)),near*v.z);o=pre(r,s.a*m);}`,
  bright: `void main(){vec4 s=texture(a,uv),c=un(s);float g=max(c.r,max(c.g,c.b));o=s*smoothstep(v.x-.1,v.x+.1,g+.0001);}`,
  glow: `void main(){vec4 s=texture(a,uv),g=texture(b,uv)*v.x;o=clamp(vec4(s.rgb+g.rgb*(1.-s.rgb),s.a+g.a*(1.-s.a)),0.,1.);o.rgb=min(o.rgb,vec3(o.a));}`,
  vignette: `void main(){vec4 s=texture(a,uv);vec2 m=local()-.5;float d=length(m)*1.4142,e=smoothstep(v.y,v.y+max(v.z,.001),d)*v.x*c1.a;o=vec4(mix(s.rgb,c1.rgb*s.a,e),s.a);}`,
  lightLeak: `void main(){vec4 s=texture(a,uv);vec2 m=local();float t=time*v.y+v.z;vec2 p=vec2(.5+.6*sin(t*1.7+1.),.5+.55*cos(t*1.1)),r=vec2(.5-.65*cos(t*.9),.5+.6*sin(t*1.3+2.));float g=exp(-dot(m-p,m-p)*5.)+.7*exp(-dot(m-r,m-r)*8.);vec3 l=c1.rgb*g*v.x;o=vec4(1.-(1.-s.rgb)*(1.-clamp(l,0.,1.)),s.a);o.rgb=min(o.rgb,vec3(s.a));}`,
  grain: `void main(){vec4 s=texture(a,uv);vec2 p=floor(local()*dim/max(v.y,.5));float n=hash(ivec3(ivec2(p)+4096,int(frame)))-.5;o=vec4(clamp(s.rgb+n*v.x*2.*s.a,0.,s.a),s.a);}`,
  halftone: `void main(){vec4 s=texture(a,uv);mat2 r=turn(v.y);vec2 p=(local()*dim)*r/v.x,g=floor(p)+.5;vec4 c=un(texture(a,back(r*(g*v.x)/dim)));if(c.a<.02)c=un(s);float e=sqrt(1.-gray(c.rgb))*.72,d=distance(p,g),w=1./(v.x*px),k=1.-smoothstep(e-w,e+w,d);vec3 h=mix(vec3(1),c.rgb*.75,k);o=vec4(mix(s.rgb,h*s.a,v.z),s.a);}`,
  pixelate: `void main(){vec2 p=local()*dim,s=vec2(max(v.x,1.)),g=(floor(p/s)+.5)*s;vec4 t=vec4(0);for(int y=0;y<4;y++)for(int x=0;x<4;x++)t+=texture(a,back((g+((vec2(x,y)+.5)/4.-.5)*s)/dim));o=t/16.;}`,
  scanlines: `void main(){vec4 s=texture(a,uv);float y=local().y*dim.y/v.y+time*v.z,l=.5+.5*cos(y*6.28318);o=vec4(s.rgb*(1.-v.x*l),s.a);}`,
  chromatic: `void main(){vec2 d=turn(v.y)*vec2(v.x*px,0)/size;vec4 s=texture(a,uv),l=texture(a,uv-d),r=texture(a,uv+d);o=vec4(l.r,s.g,r.b,max(s.a,max(l.a,r.a)));}`,
  wave: `void main(){vec2 x=turn(v.w)*vec2(1,0),y=vec2(-x.y,x.x),p=(uv-box.xy)*size/px;float e=sin((dot(p,x)/v.y-time*v.z)*6.28318)*v.x;o=texture(a,uv+y*e*px/size);}`,
  glitch: `void main(){float k=floor(time*v.z),y=floor(local().y*dim.y/v.y);float on=step(1.-v.x*.6,hash(ivec3(int(y)+4096,int(k),1)));float d=(hash(ivec3(int(y)+4096,int(k),2))-.5)*v.x*.3*box.z*on;float e=v.x*.012*box.z*(.5+hash(ivec3(int(k),3,4)));vec4 s=texture(a,uv+vec2(d,0)),l=texture(a,uv+vec2(d-e,0)),r=texture(a,uv+vec2(d+e,0));o=vec4(l.r,s.g,r.b,max(s.a,max(l.a,r.a)));}`,
  bulge: `void main(){vec2 c=v.yz*dim,p=local()*dim-c;float r=max(v.w*min(dim.x,dim.y),1.),d=length(p)/r;if(d<1.){float e=1.-d*d;p*=1.-v.x*e*.75;}o=texture(a,back((p+c)/dim));}`,
  swirl: `void main(){vec2 c=v.yz*dim,p=local()*dim-c;float r=max(v.w*min(dim.x,dim.y),1.),d=length(p)/r;if(d<1.)p=turn(-v.x*(1.-d)*(1.-d))*p;o=texture(a,back((p+c)/dim));}`,
  mirror: `void main(){vec2 m=local();if(v.x<.5)m.x=m.x>.5?1.-m.x:m.x;else if(v.x<1.5)m.x=m.x<.5?1.-m.x:m.x;else if(v.x<2.5)m.y=m.y>.5?1.-m.y:m.y;else m.y=m.y<.5?1.-m.y:m.y;o=texture(a,back(m));}`,
  outline: `void main(){vec4 s=texture(a,uv);float m=s.a;vec2 e=px*v.x/size;for(int r=1;r<=4;r++)for(int i=0;i<32;i++){float t=float(i)*.19635;m=max(m,texture(a,uv+vec2(cos(t),sin(t))*e*float(r)/4.).a);}vec4 l=vec4(c1.rgb,1)*m*c1.a;o=s+l*(1.-s.a);}`,
  luma: `void main(){vec4 s=texture(a,uv);o=vec4(gray(s.rgb));}`,
  // Between two scenes. v.x is how far it is, v.yz the way.
  mixed: `void main(){o=mix(texture(a,uv),texture(b,uv),v.x);}`,
  whip: `void main(){vec2 d=v.yz;float streak=v.w;vec4 t=vec4(0);for(int i=0;i<96;i++){vec2 p=uv-d*(v.x+((float(i)+.5)/96.-.5)*streak);float n=dot(p-.5,d)+.5;vec2 f=fract(p);t+=n>=0.&&n<=1.?texture(a,p):texture(b,f);}o=t/96.;}`,
  light: `void main(){vec4 s=mix(texture(a,uv),texture(b,uv),smoothstep(.35,.65,v.x));float e=sin(v.x*3.14159);vec2 p=vec2(mix(-.3,1.3,v.x),.35);vec2 m=(uv-p)*vec2(1,.6);float g=exp(-dot(m,m)*3.5)*e*1.9;vec3 l=vec3(1.,.62,.28)*g+vec3(1.,.9,.7)*e*e*.55;o=vec4(1.-(1.-s.rgb)*(1.-clamp(l,0.,1.)),1);}`,
  jump: `void main(){float k=floor(v.x*9.),y=floor(uv.y*22.),x=floor(uv.x*3.),e=sin(v.x*3.14159);float n=hash(ivec3(int(y),int(x),int(k)));float d=(hash(ivec3(int(y),int(k),7))-.5)*.22*e*step(.45,n);bool late=n<v.x*1.25-.125;vec2 p=uv+vec2(d,0),r=vec2(.014*e,0);vec4 s=late?texture(b,p):texture(a,p);float l=(late?texture(b,p-r):texture(a,p-r)).r,m=(late?texture(b,p+r):texture(a,p+r)).b;o=vec4(l,s.g,m,1);}`,
  squares: `void main(){float e=1.-abs(v.x*2.-1.),s=max(1.,exp2(e*6.6)*min(size.x,size.y)/1080.);vec2 p=uv*size,g=e>0.?(floor(p/s)+.5)*s:p;vec2 t=clamp(g/size,0.,1.);o=mix(texture(a,t),texture(b,t),step(.5,v.x));}`,
}
const count = 24
const warp = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D a;uniform vec2 size;uniform vec4 box;uniform mat3 inv[${count}];uniform int many;
void main(){vec2 p=box.xy+uv*box.zw;vec4 t=vec4(0);for(int i=0;i<many;i++){vec3 k=inv[i]*vec3(p,1);if(k.z<=0.)continue;vec2 m=k.xy/k.z;if(m.x<0.||m.y<0.||m.x>1.||m.y>1.)continue;t+=texture(a,m);}o=t/float(many);}`
const vertex = `#version 300 es
in vec2 p;out vec2 uv;uniform float flip;void main(){uv=p;gl_Position=vec4(p.x*2.-1.,(p.y*2.-1.)*flip,0,1);}`

type Tex = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number }
type Uniforms = { v?: number[]; q?: number[]; c1?: string; c2?: string; b?: Tex; cube?: WebGLTexture }
export type Frame = { px: number; frame: number; fps: number; box: [number, number, number, number]; dim: [number, number] }
const rgba = (c = '#000000') => [1, 3, 5, 7].map((i) => (c.length > i ? parseInt(c.slice(i, i + 2), 16) / 255 : 1))

export class Effects {
  readonly canvas = document.createElement('canvas')
  private gl: WebGL2RenderingContext
  private programs = new Map<string, { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }>()
  private spare: Tex[] = []
  private used: Tex[] = []
  private cubes = new Map<string, { item: Lut; texture: WebGLTexture }>()
  readonly limit: number
  private now!: Frame
  constructor() {
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true })
    if (!gl) throw Error('WebGL 2 is not available.')
    this.gl = gl
    this.limit = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE))
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  }
  get lost() {
    return this.gl.isContextLost()
  }
  private program(name: string) {
    const found = this.programs.get(name)
    if (found) return found
    const { gl } = this,
      p = gl.createProgram()!
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, name === 'warp' ? warp : head + (shaders[name] ?? transitionShaders[name.slice(11)])],
    ] as const) {
      const s = gl.createShader(kind)!
      gl.shaderSource(s, text)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        const error = gl.getShaderInfoLog(s)
        gl.deleteShader(s)
        gl.deleteProgram(p)
        throw Error('The effect ' + name + ' does not run here. ' + error)
      }
      gl.attachShader(p, s)
      gl.deleteShader(s)
    }
    gl.bindAttribLocation(p, 0, 'p')
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const error = gl.getProgramInfoLog(p) || (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join(' ')
      gl.deleteProgram(p)
      throw Error('The effect ' + name + ' does not run here. ' + error)
    }
    for (const s of gl.getAttachedShaders(p) ?? []) gl.detachShader(p, s)
    const made = { p, at: new Map<string, WebGLUniformLocation | null>() }
    this.programs.set(name, made)
    return made
  }
  private take(w: number, h: number): Tex {
    const { gl } = this
    const i = this.spare.findIndex((t) => t.w === w && t.h === h)
    if (i >= 0) {
      const t = this.spare.splice(i, 1)[0]
      this.used.push(t)
      return t
    }
    const t = gl.createTexture()!,
      f = gl.createFramebuffer()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const made = { t, f, w, h }
    this.used.push(made)
    return made
  }
  private give(t: Tex) {
    const i = this.used.indexOf(t)
    if (i < 0) return
    this.used.splice(i, 1)
    this.spare.push(t)
    let pixels = this.spare.reduce((n, tex) => n + tex.w * tex.h, 0)
    while (this.spare.length > 9 || pixels > 4096 ** 2) {
      const old = this.spare.shift()!
      pixels -= old.w * old.h
      this.gl.deleteTexture(old.t)
      this.gl.deleteFramebuffer(old.f)
    }
  }
  private load(source: HTMLCanvasElement) {
    const { gl } = this,
      t = this.take(source.width, source.height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, t.t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source)
    return t
  }
  // Draws `from` through a shader into a texture, or on the canvas when `to` is null.
  private draw(name: string, from: Tex, u: Uniforms = {}, to: Tex | null = this.take(from.w, from.h), more?: (at: (n: string) => WebGLUniformLocation | null) => void) {
    const { gl, now } = this,
      { p, at } = this.program(name)
    gl.useProgram(p)
    const spot = (n: string) => {
      if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n))
      return at.get(n)!
    }
    if (!to && (this.canvas.width !== from.w || this.canvas.height !== from.h) && !more) {
      this.canvas.width = from.w
      this.canvas.height = from.h
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f ?? null)
    gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height)
    gl.uniform1f(spot('flip'), to ? 1 : -1)
    gl.uniform2f(spot('size'), from.w, from.h)
    gl.uniform2f(spot('dim'), now.dim[0], now.dim[1])
    gl.uniform4fv(spot('box'), now.box)
    gl.uniform4fv(spot('v'), [...(u.v ?? []), 0, 0, 0, 0].slice(0, 4))
    gl.uniform4fv(spot('q'), [...(u.q ?? []), 0, 0, 0, 0].slice(0, 4))
    gl.uniform4fv(spot('c1'), rgba(u.c1))
    gl.uniform4fv(spot('c2'), rgba(u.c2))
    gl.uniform1f(spot('px'), now.px)
    gl.uniform1f(spot('frame'), now.frame)
    gl.uniform1f(spot('time'), now.frame / now.fps)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, from.t)
    gl.uniform1i(spot('a'), 0)
    gl.uniform1i(spot('b'), 1)
    gl.uniform1i(spot('cube'), 2)
    if (u.b) {
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, u.b.t)
    }
    if (u.cube) {
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_3D, u.cube)
    }
    more?.(spot)
    gl.disable(gl.BLEND)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return to!
  }
  private blur(from: Tex, sigma: number) {
    if (sigma < 0.2) return this.draw('copy', from)
    // A wide blur works on a smaller picture. The eye sees no difference.
    let t = from,
      s = sigma
    while (s > 5 && t.w > 8 && t.h > 8) {
      const next = this.draw('copy', t, {}, this.take(Math.ceil(t.w / 2), Math.ceil(t.h / 2)))
      if (t !== from) this.give(t)
      t = next
      s /= 2
    }
    const x = this.draw('gauss', t, { v: [1 / t.w, 0, s] }),
      y = this.draw('gauss', x, { v: [0, 1 / t.h, s] })
    this.give(x)
    if (t !== from) this.give(t)
    if (y.w === from.w && y.h === from.h) return y
    const big = this.draw('copy', y, {}, this.take(from.w, from.h))
    this.give(y)
    return big
  }
  private cube(l: Lut) {
    const { gl } = this,
      old = this.cubes.get(l.id)
    if (old?.item === l) return old.texture
    if (old) gl.deleteTexture(old.texture)
    else if (this.cubes.size >= 8) {
      const [id, entry] = this.cubes.entries().next().value!
      gl.deleteTexture(entry.texture)
      this.cubes.delete(id)
    }
    const bytes = Uint8Array.from(atob(l.bytes), (c) => c.charCodeAt(0))
    const t = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_3D, t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, l.size, l.size, l.size, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes)
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR)
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE)
    this.cubes.set(l.id, { item: l, texture: t })
    return t
  }
  // Runs a list of effects. The result stays on `canvas` until the next call.
  run(source: HTMLCanvasElement, now: Frame, list: EffectNow[], lut: (id: string) => Lut | undefined) {
    this.now = now
    let t = this.load(source)
    const next = (n: Tex) => {
      this.give(t)
      t = n
    }
    for (const { kind, n, c, lut: id } of list) {
      const v = Object.values(n),
        colors = Object.values(c)
      if (kind === 'motionBlur') continue
      if (kind === 'blur') next(this.blur(t, (n.amount / 2) * now.px))
      else if (kind === 'glow') {
        const lit = this.draw('bright', t, { v: [n.threshold] }),
          soft = this.blur(lit, (n.amount / 2) * now.px)
        const out = this.draw('glow', t, { v: [n.strength], b: soft })
        this.give(lit)
        this.give(soft)
        next(out)
      } else if (kind === 'lut') {
        const table = id && lut(id)
        if (table) next(this.draw('lut', t, { v: [n.amount, table.size], cube: this.cube(table) }))
      } else if (kind === 'mirror') next(this.draw('mirror', t, { v: [['left', 'right', 'top', 'bottom'].indexOf(c.side)] }))
      else if (Object.hasOwn(shaders, kind)) next(this.draw(kind, t, { v, c1: colors[0], c2: colors[1] }))
    }
    this.draw('copy', t, {}, null)
    this.give(t)
    return this.canvas
  }
  luma(source: HTMLCanvasElement) {
    this.now = { px: 1, frame: 0, fps: 1, box: [0, 0, 1, 1], dim: [1, 1] }
    const t = this.load(source)
    this.draw('luma', t, {}, null)
    this.give(t)
    return this.canvas
  }
  // Draws a picture through one or more placements and takes their mean. Each matrix
  // goes from the target, in units, to the picture, from 0 to 1.
  warp(source: HTMLCanvasElement, target: { x: number; y: number; w: number; h: number }, k: number, inverse: number[][]) {
    const { gl } = this,
      t = this.load(source)
    this.now = { px: 1, frame: 0, fps: 1, box: [target.x, target.y, target.w, target.h], dim: [1, 1] }
    this.canvas.width = Math.max(1, Math.round(target.w * k))
    this.canvas.height = Math.max(1, Math.round(target.h * k))
    const list = inverse.slice(0, count)
    this.draw('warp', t, {}, null, (at) => {
      gl.uniform1i(at('many'), list.length)
      gl.uniformMatrix3fv(at('inv'), true, list.flat())
    })
    this.give(t)
    return this.canvas
  }
  between(a: HTMLCanvasElement, b: HTMLCanvasElement, kind: string, t: number, raw: number, way: [number, number], px: number, options: Pick<Plan, 'angle' | 'softness' | 'color'>) {
    this.now = { px, frame: 0, fps: 1, box: [0, 0, 1, 1], dim: [a.width / px, a.height / px] }
    const x = this.load(a),
      y = this.load(b)
    if (kind === 'blur') {
      const both = this.draw('mixed', x, { v: [t], b: y }),
        out = this.blur(both, Math.sin(Math.PI * t) * 0.03 * a.width)
      this.draw('copy', out, {}, null)
      this.give(both)
      this.give(out)
    } else if (Object.hasOwn(transitionShaders, kind)) {
      this.draw('transition/' + kind, x, { v: [t, ...way], q: [options.angle ?? 0, options.softness ?? 0], c1: options.color, b: y }, null)
    } else {
      const name = { whip: 'whip', light: 'light', glitch: 'jump', pixels: 'squares' }[kind]!
      const v = kind === 'whip' ? [t, way[0], way[1], Math.max(0, Math.sin(Math.PI * raw)) * 0.35] : [t]
      this.draw(name, x, { v, b: y }, null)
    }
    this.give(x)
    this.give(y)
    return this.canvas
  }
  close() {
    const { gl } = this
    for (const { p } of this.programs.values()) gl.deleteProgram(p)
    for (const { texture } of this.cubes.values()) gl.deleteTexture(texture)
    for (const { t, f } of [...this.spare, ...this.used]) {
      gl.deleteTexture(t)
      gl.deleteFramebuffer(f)
    }
    this.programs.clear()
    this.cubes.clear()
    this.spare = []
    this.used = []
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
