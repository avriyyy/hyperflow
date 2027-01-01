import type { Piece } from './canvas'

// What the shelf offers. A name like flowchart.delay is a symbol of draw.io, read from stencil-data.json.
export type Shape = Piece & { name: string; words?: string; symbol?: string }
export type Group = { name: string; shut?: boolean; shapes: Shape[] }

const shape = (tool: string, name: string, words = '', data?: Record<string, unknown>): Shape => ({ tool, name, words, data })
const symbol = (symbol: string, name: string, words = ''): Shape => ({ tool: 'rectangle', name, words, symbol })
const named = (prefix: string, list: string) =>
  list.split(' ').map((s) => {
    const plain = s.replace(/[_-]/g, ' ').replace(/[()]/g, '')
    return symbol(prefix + '.' + s, plain[0].toUpperCase() + plain.slice(1))
  })
const rows = (...list: string[]) => list.map((s) => Object.fromEntries(s.split('|').map((v, i) => [['key', 'name', 'type'][i], v]).filter(([, v]) => v)))

export const groups: Group[] = [
  {
    name: 'General',
    shapes: [
      shape('rectangle', 'Rectangle', 'box square kotak persegi'),
      shape('rounded', 'Rounded rectangle', 'box step kotak'),
      shape('ellipse', 'Ellipse', 'circle oval lingkaran'),
      shape('diamond', 'Diamond', 'decision rhombus belah ketupat'),
      shape('triangle', 'Triangle', 'segitiga'),
      shape('hexagon', 'Hexagon', 'segi enam'),
      shape('parallelogram', 'Parallelogram', 'input output data jajar genjang'),
      shape('cylinder', 'Cylinder', 'database storage tabung'),
      shape('document', 'Document', 'file paper dokumen'),
      shape('cloud', 'Cloud', 'internet awan'),
      shape('note', 'Note', 'sticky memo catatan'),
      shape('actor', 'Person', 'actor user stick figure orang'),
      shape('text', 'Text', 'label tulisan'),
      symbol('basic.rectangular_callout', 'Callout', 'speech bubble'),
      symbol('basic.star', 'Star', 'bintang'),
    ],
  },
  {
    name: 'Lines',
    shapes: [
      shape('link', 'Arrow', 'connector panah'),
      shape('line', 'Line', 'connector garis', { line: 'straight', end: 'none' }),
      shape('link', 'Straight arrow', 'connector panah lurus', { line: 'straight' }),
      shape('link', 'Curved arrow', 'connector panah lengkung', { line: 'curved' }),
      shape('link', 'Dashed arrow', 'connector panah putus', { dash: 'dashed' }),
      shape('link', 'Arrow both ways', 'connector two way dua arah', { start: 'arrow' }),
      shape('link', 'One to many', 'relation entity crow foot', { start: 'one', end: 'many' }),
      shape('link', 'Inheritance', 'uml class extends', { end: 'inheritance' }),
      shape('link', 'Composition', 'uml class', { start: 'composition', end: 'none' }),
    ],
  },
  {
    name: 'Flowchart',
    shapes: [
      shape('rounded', 'Start or end', 'terminator mulai selesai', { radius: 34 }),
      shape('rectangle', 'Process', 'step action proses'),
      shape('diamond', 'Decision', 'question if keputusan'),
      shape('parallelogram', 'Input or output', 'data masukan keluaran'),
      shape('document', 'Document', 'dokumen'),
      symbol('flowchart.multi-document', 'Documents', 'multiple dokumen'),
      shape('cylinder', 'Database', 'storage basis data'),
      symbol('flowchart.stored_data', 'Stored data', 'storage'),
      symbol('flowchart.internal_storage', 'Internal storage', 'memory'),
      symbol('flowchart.predefined_process', 'Subprocess', 'predefined function'),
      symbol('flowchart.manual_input', 'Manual input', 'keyboard'),
      symbol('flowchart.manual_operation', 'Manual operation', 'by hand'),
      symbol('flowchart.preparation', 'Preparation', 'setup'),
      symbol('flowchart.delay', 'Delay', 'wait tunggu'),
      symbol('flowchart.display', 'Display', 'screen layar'),
      symbol('flowchart.loop_limit', 'Loop limit', 'repeat'),
      symbol('flowchart.merge_or_storage', 'Merge', 'join'),
      symbol('flowchart.extract_or_measurement', 'Extract', 'split'),
      symbol('flowchart.summing_function', 'Summing', 'and'),
      symbol('flowchart.or', 'Or', ''),
      symbol('flowchart.collate', 'Collate', ''),
      symbol('flowchart.sort', 'Sort', 'urutkan'),
      symbol('flowchart.card', 'Card', 'punched'),
      symbol('flowchart.off-page_reference', 'To another page', 'off page reference'),
      symbol('flowchart.on-page_reference', 'To another place', 'on page reference connector'),
      symbol('flowchart.annotation_2', 'Annotation', 'comment bracket'),
    ],
  },
  {
    name: 'Tables and areas',
    shapes: [
      shape('table', 'Table', 'entity database er relational tabel', { rows: rows('PK|id|int', 'FK|owner_id|int', '|name|text') }),
      shape('table', 'Class', 'uml object kelas', { text: [{ text: 'Class' }], rows: rows('+|name|string', '+|save()|void') }),
      shape('container', 'Container', 'group area boundary kelompok'),
      shape('swimlane', 'Swimlane', 'lane pool department jalur'),
    ],
  },
  {
    name: 'Block arrows',
    shut: true,
    shapes: named(
      'arrows',
      'arrow_right arrow_left arrow_up arrow_down two_way_arrow_horizontal two_way_arrow_vertical quad_arrow triad_arrow left_and_up_arrow bent_right_arrow bent_left_arrow bent_up_arrow u_turn_arrow u_turn_down_arrow u_turn_left_arrow u_turn_right_arrow u_turn_up_arrow circular_arrow chevron_arrow signal-in_arrow notched_signal-in_arrow right_notched_arrow striped_arrow sharp_edged_arrow slender_left_arrow slender_two_way_arrow jump-in_arrow_1 jump-in_arrow_2 callout_up_arrow callout_double_arrow callout_quad_arrow',
    ),
  },
  {
    name: 'More shapes',
    shut: true,
    shapes: named(
      'basic',
      'trapezoid pentagon octagon orthogonal_triangle parallelepiped cone cross x tick half_circle moon heart sun flash wave banner cloud_callout cloud_rect oval_callout loud_callout rounded_rectangular_callout pointed_oval 4_point_star 6_point_star 8_point_star no_symbol smiley',
    ),
  },
  {
    name: 'BPMN',
    shut: true,
    shapes: [
      shape('rounded', 'Task', 'activity tugas'),
      ...named(
        'bpmn',
        'gateway gateway_and gateway_or gateway_complex gateway_xor_(data) gateway_xor_(event) general_start general_intermediate general_end message_start message_intermediate message_end timer_start timer_intermediate rule_start rule_intermediate link_start link_intermediate link_end error_intermediate error_end cancel_intermediate cancel_end compensation_intermediate compensation_end multiple_start multiple_intermediate multiple_end terminate user_task manual_task service_task script_task business_rule_task',
      ),
    ],
  },
]
// Logos that diagrams of systems need most. The library has the others.
export const logos =
  'aws google-cloud azure cloudflare docker kubernetes nginx linux postgresql mysql mongodb redis firebase supabase amazon-s3 aws-lambda apache-kafka rabbitmq node-js python php laravel react next-js vue flutter android apple github claude chatgpt gemini'
    .split(' ')
    .map((s) => 'logo-' + s)
