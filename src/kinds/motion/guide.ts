import { amountList, blends, eases, effectList, loops, looks, shapes, transitionList } from './catalog'

export const counter = `export default function Counter() {
  const { fps } = useFilm()
  const t = at(useFrame(), [0, fps], [0, 1], 'out')
  const count = Math.round(input('end') * t)
  return <Fill style={{ color: input('ink'), fontSize: 188, fontWeight: 700 }}>
    {count + '%'}
  </Fill>
}`
export const headline = `export default function Headline() {
  const f = useFrame()
  const lift = at(f, [0, 14], [42, 0], 'out')
  return <Fill style={{ top: lift, fontSize: 108, fontWeight: 700,
    color: input('ink'), opacity: at(f, [0, 10], [0, 1]) }}>
    {input('title')}
  </Fill>
}`
export const schedule = `export default function Evening() {
  const f = useFrame()
  const stops = ['Harbour', 'Night market', 'Last tram']
  return <Column gap={36} justify="center" style={{ padding: [80, 140] }}>
    {stops.map((name, i) => {
      const t = springAt(f - i * 6, { damping: 20 })
      return <Row gap={32} align="center" style={{ height: 140, opacity: clamp(t) }}>
        <Path d="M10 70H130" stroke={input('accent')} strokeWidth={10} to={clamp(t)} style={{ width: 140, height: 140 }} />
        <Text style={{ fontSize: 96, fontWeight: 700, color: input('ink') }}>{name}</Text>
      </Row>
    })}
  </Column>
}`
export const examples: { id: string; data: Record<string, unknown> }[][] = [
  [
    {
      id: 'night',
      data: { type: 'scene', name: 'Night service', length: 120, background: '#132c27', transition: { kind: 'fade', length: 10 } },
    },
    {
      id: 'moon',
      data: {
        type: 'shape',
        in: 'night',
        shape: 'ellipse',
        x: 865,
        y: 174,
        w: 190,
        h: 190,
        color: '#d7fe90',
        keys: {
          y: [
            { frame: 0, value: 210, ease: 'out' },
            { frame: 18, value: 174 },
          ],
        },
      },
    },
    {
      id: 'service',
      data: {
        type: 'code',
        in: 'night',
        tsx: headline,
        inputs: { title: { type: 'text', default: 'Open until midnight' }, ink: { type: 'color', default: '#f5f3e9' } },
      },
    },
  ],
  [
    { id: 'impact', data: { type: 'scene', name: 'Impact', length: 135, background: '#f5f3e9' } },
    {
      id: 'growth',
      data: {
        type: 'code',
        in: 'impact',
        tsx: counter,
        inputs: { end: { type: 'number', min: 0, max: 100, default: 28 }, ink: { type: 'color', default: '#174c40' } },
      },
    },
    {
      id: 'detail',
      data: {
        type: 'text',
        in: 'impact',
        runs: [{ text: 'More evening visits' }],
        align: 'center',
        enter: 'rise',
        by: 'word',
        start: 14,
        x: 192,
        y: 685,
        w: 1536,
        h: 120,
        size: 64,
        color: '#174c40',
      },
    },
  ],
]
examples.push([
  {
    id: 'route',
    data: { type: 'scene', name: 'Route', length: 150, background: '#f5f3e9', transition: { kind: 'morph', length: 16 } },
  },
  {
    id: 'trip',
    data: {
      type: 'group',
      in: 'route',
      keys: {
        scale: [
          { frame: 0, value: 0.92, ease: 'out' },
          { frame: 24, value: 1 },
        ],
      },
    },
  },
  {
    id: 'line',
    data: {
      type: 'shape',
      in: 'trip',
      shape: 'path',
      d: 'M260 760C560 300 1240 980 1660 380',
      fill: false,
      strokeColor: '#174c40',
      strokeWidth: 14,
      keys: {
        to: [
          { frame: 0, value: 0, ease: 'smooth' },
          { frame: 60, value: 1 },
        ],
      },
    },
  },
  {
    id: 'dot',
    data: {
      type: 'shape',
      in: 'trip',
      shape: 'ellipse',
      w: 64,
      h: 64,
      color: '#ee542e',
      route: 'M260 760C560 300 1240 980 1660 380',
      keys: {
        travel: [
          { frame: 0, value: 0, ease: 'smooth' },
          { frame: 60, value: 1 },
        ],
      },
      effects: [{ kind: 'glow', amount: 30, strength: 0.8 }],
    },
  },
])
export const guide = `Make one film, then ordered scenes, each with one clear idea. Read the outline first. Reuse the existing film and replace the starter scene. Use the project brand. Lead with the strongest picture. Give each line 2–4 seconds to read, more for long captions. Keep type inside the central 84%, especially on phones. Enter over 300–600 ms with ease out, stagger units by 40–80 ms, hold still, leave faster. Repeat one or two gestures. Avoid constant bouncing, glowing blobs and transitions on every cut. Align sound accents with cuts and fade silence in and out.

Time is integer frames from zero. film has w,h (1920,1080), fps (30, up to 60), background (hex). scene has name, length (4 seconds by default), background, hidden (plays only where a nest shows it) and transition {kind,length,way,angle,ease} into the next scene. Overlaps subtract from the total and stop at half the shorter scene. Top-level marker has name,start. audio has media (uploaded media id), start, length, trim, volume (1), fadeIn, fadeOut. open_from_computer with fileId brings pictures and sounds of the user in, add_from_library has effects and music.

Layers use in:sceneId, ordered back to front. Set name, start (scene relative), length (defaults to the remaining time), x,y,w,h (pixels, default full frame), rotate, opacity (0..1), scale, skewX, skewY, anchorX, anchorY (0..1), tiltX, tiltY (3D, with perspective), cropLeft… (0..1), radius, borderWidth, borderColor, shadowX, shadowY, shadowBlur, shadowColor, flipX, flipY, blend. Every number can have keys:{name:[{frame,value,ease}]} in layer frames. Ease applies towards the next key: ${eases.join(', ')} or [x1,y1,x2,y2]. repeat:{name:loop|pingpong} plays the keys again and again.
effects:[{kind,…amounts,keys,repeat}] run in order. mask:{layer,by:alpha|luma,invert} shows a layer only inside another one beside it. route (SVG path) with travel 0..1 and turn moves the middle of a layer along a path.
group holds layers that move together: their x,y start at its corner, their frames at its start. adjust puts its effects on everything below it. nest shows another scene: {scene,fit}.
text and caption take runs:[{text,bold?,italic?,color?,font?,size?}], font,size,color,bold,align,valign,tracking,lineHeight,gradient,strokeColor,strokeWidth,background,padding,fitText,textPath, enter, leave, loop, by (letter|word|line), stagger, enterLength, leaveLength (frames).
shape uses shape (${shapes.join('|')}), color, gradient:{kind:linear|radial|mesh,colors:[{color}]}, gradientAngle, strokeColor, strokeWidth, dash, gap, fill:false, radius, points, inner, angle, sweep, d. from and to (0..1) draw a line on. morphTo (a shape or path) with morph 0..1 changes the shape. chart uses a nonnegative data array and color. picture uses a picture id and fit (fill|contain|cover|none). living also needs source:{file,item,rev}. video uses media id, trim, fit. Never use URLs.
Names and ranges: get_file_guide with topic effects, looks, transitions, amounts or code. look_at_file shows one still without code layers, 3D depth and the effects that need WebGL.

Use code only for custom motion. Put a default function in tsx, no imports. Each call starts fresh. In an isolated canvas it draws <Fill>, <Box>, <Row gap align justify>, <Column>, <Text> (wraps), <Path d stroke from to>, <Canvas draw>, <Shader code uniforms>, <Sequence from length>, <Series>, div, span, img src={input('photo')}. Parts overlap except in Row and Column. Style uses left,top,width,height (px numbers or percentages), rotate, scale, opacity, borderRadius, background, color, fontFamily, fontWeight, fontSize, textAlign. No DOM, storage, dates, unseeded randomness or network. Topic code has every prop and helper with an example.
useFilm() returns w,h,fps,background. useFrame() is local. at(frame,[times],[numbers],ease) clamps. spring(frame,duration) returns progress. random(seed) is repeatable. Declare inputs by key on the layer: {type,default}, types text, color, picture, number (min,max,step), choice (options). Read input('key') or function props. Override values/key to edit without changing defaults. Check a held frame and read check before exporting.

Use list_library with type effect, transition, text, block or caption. Use add_from_library with place.scene, place.layer, place.startFrame or place.leave. Blocks expand into editable groups. Get topic examples for edit batches.`

export const topics: Record<string, string> = {
  effects:
    'effects:[{kind, amounts}]. Name (normal value, range). Amounts take keys inside the effect. Order counts. off:true switches one off.\n' +
    effectList() +
    '\nA lut item stands at the top: {type:lut,name,size (33 at most),bytes: size³ RGB bytes as base64, red changes fastest}.\nblend: ' +
    blends.join(', '),
  looks:
    'enter and leave: ' +
    Object.keys(looks).join(', ') +
    '. loop: ' +
    Object.keys(loops).join(', ') +
    ' (loopSpeed 1). typewriter, scramble and tracking go by letter. count counts every number in the text up from zero. highlight sweeps a marker of color highlight behind the words; shimmer passes that color through them. Loops suit one word, not a paragraph.',
  transitions: transitionList() + '\nease: ' + eases.join(', ') + ' (smooth). For morph give a layer the same name in both scenes.',
  code: `Fill, div, span, img: boxes that overlap, words centred on one line. Style: left,top,width,height,rotate,scale,opacity,borderRadius,background,color,fontFamily,fontWeight,fontSize,textAlign.
Box, Row, Column, Text, Path, Canvas, Shader take those and skewX, skewY, scaleX, scaleY, origin [0..1,0..1], padding (n or [y,x]), borderWidth, borderColor, shadow {x,y,blur,color}, overflow 'hidden', clipPath (SVG path), filter ('blur(8px)', any CSS filter without url), blend (multiply, screen, add …).
Row and Column: gap, align (stretch|start|center|end), justify (start|center|end|between). A part has its own size, a given width or height, or a share of the rest with style grow. A Box without a size takes the rest.
Text: words and span only. Wraps at its width, starts at the top left. textAlign, verticalAlign (top|middle|bottom), lineHeight (1.2), letterSpacing (px), fontStyle, stroke, strokeWidth. fit makes it as large as its box.
Path: d, view [w,h] (the size d is drawn in), fill, stroke, strokeWidth, dash, dashShift, from, to (0..1 draws it on), cap, join.
Canvas: draw={(ctx,{w,h,frame,fps,image})=>{…}} with a 2D context of its own. image(input('photo')) is a picture for ctx.drawImage.
Shader: code is GLSL ES 3 with vec4 image(vec2 uv), uv 0..1 from the top left. It has size, frame, time and your uniforms: number, boolean, color (vec3, or vec4 with opacity), list (vec2–vec4, longer is float[]), picture input (sampler2D). What stands inside <Shader> is sampler2D source.
gradient('linear'|'radial',[colors or {color,at}],angle) works as background, color, fill and stroke of these.
noise(x,y,z,seed) -1..1. springAt(frame,{stiffness,damping,mass,velocity,from,to}). mix(a,b,t) for numbers, lists and colors. clamp(v,low,high). loop(frame,length). pingpong(frame,length). measureText(text,style,width) gives w,h,lines. pathLength(d). pathPoint(d,t) gives x,y,angle. pathPart(d,from,to). morphPath(a,b,t).
Name a font in fontFamily: 'Inter' or any other of Hyperflow, up to four in one layer. A frame may take half a second.
Example: ${JSON.stringify(schedule)}`,
  amounts: 'Name, normal value (range):\n' + amountList(),
  examples: examples.map((batch) => JSON.stringify(batch)).join('\n'),
}
const layer =
  'name,start,length,offset,x,y,w,h, every amount (topic amounts),keys,repeat,effects[],blend,mask{layer,by,invert},flipX,flipY,borderColor,shadowColor,route,turn'
const text =
  'every layer field, runs[],font,bold,color,align,valign,gradient,strokeColor,enter,leave,loop,loopSpeed,enterLength,leaveLength,by,stagger,staggerOrder,emphasis,emphasisWord,background,highlight,fitText,textPath'
export const fields =
  Object.entries({
    film: 'w,h,fps,background',
    scene: 'name*,length,transition{kind,length,way,angle,softness,color,ease},background,hidden,source{file,item,rev}',
    marker: 'name*,start*',
    'every layer': layer,
    text,
    caption: text + ',maxWords,karaoke',
    shape: 'every layer field, shape,color,fill,gradient,strokeColor,d,view[w,h] (size d is drawn in),round,morphTo',
    chart: 'every layer field, data*[],color',
    picture: 'every layer field, picture*,fit',
    living: 'every layer field, picture*,source*,fit',
    video: 'every layer field, media*,trim,fit,still',
    code: 'every layer field, tsx*,inputs{},values{},still',
    'group, adjust': 'every layer field',
    nest: 'every layer field, scene*,fit,clear (without its background)',
    audio: 'name,start,length,media*,trim,volume,volumeKeys,fadeIn,fadeOut,role,duck,loopAudio,speed,reverse,low,mid,high',
    media: 'name*,mime*,seconds*, holds chunk{bytes*}',
    lut: 'name*,size*,bytes*',
  })
    .map(([k, v]) => k + ': ' + v)
    .join('\n') + '\n* is needed. Frames are whole numbers. Colors are #rrggbb or #rrggbbaa.'
