import { free, gives, ground, type Can, type Part, type Pin } from '../kit'

// "4 adc touch !note": the number in code, what it can do besides in and out, and a care.
const pins = (volts: number, most: number, text: string) =>
  Object.fromEntries(
    text
      .trim()
      .split('\n')
      .map((line): [string, Pin] => {
        const [what, care] = line.split('!'),
          [name, io, ...more] = what.trim().split(/\s+/),
          only = more[0] === 'only'
        return [name, { io, can: [...(only ? (['in'] as Can[]) : (['in', 'out'] as Can[])), ...((only ? more.slice(1) : more) as Can[])], most, high: volts, ...(care && { care: care.trim() }) }]
      }),
  )
const adc2 = '!Analog reading on this pin stops while Wi-Fi is on.'

export const boards: Part[] = [
  {
    id: 'arduino-uno-r3',
    name: 'Arduino Uno R3',
    short: 'Uno',
    ref: 'U',
    group: 'Boards',
    words: 'arduino uno atmega328p avr board microcontroller mikrokontroler papan',
    about: 'ATmega328P, 5 V, 14 digital pins and 6 analog inputs.',
    chip: { name: 'ATmega328P', fqbn: 'arduino:avr:uno', runs: 'avr' },
    pins: {
      ...pins(5, 5.5, `
        D0 0 rx !Also the USB serial line. Leave it free while a program is uploaded.
        D1 1 tx !Also the USB serial line. Leave it free while a program is uploaded.
        D2 2
        D3 3 pwm
        D4 4
        D5 5 pwm
        D6 6 pwm
        D7 7
        D8 8
        D9 9 pwm
        D10 10 pwm cs
        D11 11 pwm mosi
        D12 12 miso
        D13 13 sck
        A0 A0 adc
        A1 A1 adc
        A2 A2 adc
        A3 A3 adc
        A4 A4 adc sda
        A5 A5 adc scl
        SDA A4 adc sda
        SCL A5 adc scl
        MOSI 11 pwm mosi
        MISO 12 miso
        SCK 13 sck`),
      AREF: free,
      NC: free,
      IOREF: gives(5),
      '3V3': gives(3.3),
      '5V': gives(5),
      '5V.2': gives(5),
      '5V.3': gives(5),
      VIN: { needs: [7, 12] },
      GND: ground,
      'GND.2': ground,
      'GND.3': ground,
      'GND.4': ground,
      'GND.5': ground,
      RESET: { most: 5.5 },
      'RESET.2': { most: 5.5 },
      // The other header programs the USB chip.
      'RESET.3': free,
      'MOSI.2': free,
      'MISO.2': free,
      'SCK.2': free,
    },
    joins: [
      ['GND', 'GND.2', 'GND.3', 'GND.4', 'GND.5'],
      ['5V', '5V.2', '5V.3', 'IOREF'],
      ['RESET', 'RESET.2'],
      ['A4', 'SDA'],
      ['A5', 'SCL'],
      ['D11', 'MOSI'],
      ['D12', 'MISO'],
      ['D13', 'SCK'],
    ],
  },
  {
    id: 'esp32-devkit-v1',
    name: 'ESP32 DevKit V1',
    short: 'ESP32',
    ref: 'U',
    group: 'Boards',
    words: 'esp32 doit devkit wroom 30 pin wifi bluetooth iot board microcontroller mikrokontroler papan',
    about: 'ESP32-WROOM-32 with Wi-Fi and Bluetooth, 3.3 V, 30 pins.',
    chip: { name: 'ESP32', fqbn: 'esp32:esp32:esp32doit-devkit-v1', runs: 'esp' },
    draws: 160,
    pins: {
      ...pins(3.3, 3.6, `
        VP 36 only adc
        VN 39 only adc
        D34 34 only adc
        D35 35 only adc
        D32 32 pwm adc touch
        D33 33 pwm adc touch
        D25 25 pwm adc dac ${adc2}
        D26 26 pwm adc dac ${adc2}
        D27 27 pwm adc touch ${adc2}
        D14 14 pwm adc touch ${adc2}
        D12 12 pwm adc touch !Has to be low while the board starts, or it does not start.
        D13 13 pwm adc touch ${adc2}
        D23 23 pwm mosi
        D22 22 pwm scl
        TX0 1 tx !Also the USB serial line. Leave it free while a program is uploaded.
        RX0 3 rx !Also the USB serial line. Leave it free while a program is uploaded.
        D21 21 pwm sda
        D19 19 pwm miso
        D18 18 pwm sck
        D5 5 pwm cs
        TX2 17 pwm tx
        RX2 16 pwm rx
        D4 4 pwm adc touch ${adc2}
        D2 2 pwm adc touch !Also the blue lamp of the board. It has to be low or free during an upload.
        D15 15 pwm adc touch ${adc2}`),
      EN: { most: 3.6 },
      GND: ground,
      'GND.2': ground,
      VIN: gives(5),
      '3V3': gives(3.3),
    },
    joins: [['GND', 'GND.2']],
  },
  {
    id: 'arduino-nano',
    name: 'Arduino Nano',
    short: 'Nano',
    ref: 'U',
    group: 'Boards',
    words: 'arduino nano atmega328p avr board microcontroller mikrokontroler papan small',
    about: 'ATmega328P, 5 V, sits in a breadboard. 14 digital pins and 8 analog inputs.',
    chip: { name: 'ATmega328P', fqbn: 'arduino:avr:nano', runs: 'avr' },
    plugs: true,
    pins: {
      ...pins(5, 5.5, `
        D13 13 sck
        A0 A0 adc
        A1 A1 adc
        A2 A2 adc
        A3 A3 adc
        A4 A4 adc sda
        A5 A5 adc scl
        A6 A6 only adc !Only for analogRead. It has no digital input.
        A7 A7 only adc !Only for analogRead. It has no digital input.
        D12 12 miso
        D11 11 pwm mosi
        D10 10 pwm cs
        D9 9 pwm
        D8 8
        D7 7
        D6 6 pwm
        D5 5 pwm
        D4 4
        D3 3 pwm
        D2 2
        RX0 0 rx !Also the USB serial line. Leave it free while a program is uploaded.
        TX1 1 tx !Also the USB serial line. Leave it free while a program is uploaded.`),
      AREF: free,
      '3V3': gives(3.3),
      '5V': gives(5),
      VIN: { needs: [7, 12] },
      GND: ground,
      'GND.2': ground,
      RESET: { most: 5.5 },
      'RESET.2': { most: 5.5 },
    },
    joins: [
      ['GND', 'GND.2'],
      ['RESET', 'RESET.2'],
    ],
  },
  {
    id: 'nodemcu-esp8266',
    name: 'NodeMCU ESP8266',
    short: 'NodeMCU',
    ref: 'U',
    group: 'Boards',
    words: 'nodemcu esp8266 esp-12e v2 wifi iot board microcontroller mikrokontroler papan',
    about: 'ESP8266 with Wi-Fi, 3.3 V. One analog input. Run uses ESP32 compatibility mode for Arduino sketches.',
    chip: { name: 'ESP8266', fqbn: 'esp8266:esp8266:nodemcuv2', runs: 'esp' },
    draws: 80,
    plugs: true,
    pins: {
      ...pins(3.3, 3.6, `
        A0 A0 only adc
        D0 16 pwm
        D1 5 pwm scl
        D2 4 pwm sda
        D3 0 pwm !Has to be high while the board starts, or it waits for an upload.
        D4 2 pwm !Also the blue lamp of the board, lit when it is low. It has to be high while the board starts.
        D5 14 pwm sck
        D6 12 pwm miso
        D7 13 pwm mosi
        D8 15 pwm cs !Has to be low while the board starts, or it does not start.
        RX 3 rx !Also the USB serial line. Leave it free while a program is uploaded.
        TX 1 tx !Also the USB serial line. Leave it free while a program is uploaded.
        SD3 10 !Used by the memory of the board. Take another pin.
        SD2 9 !Used by the memory of the board. Take another pin.
        SD1 8 !Used by the memory of the board. Take another pin.
        SD0 7 !Used by the memory of the board. Take another pin.
        CMD 11 !Used by the memory of the board. Take another pin.
        CLK 6 !Used by the memory of the board. Take another pin.`),
      RSV: free,
      'RSV.2': free,
      EN: { most: 3.6 },
      RST: { most: 3.6 },
      VIN: gives(5),
      '3V3': gives(3.3),
      '3V3.2': gives(3.3),
      '3V3.3': gives(3.3),
      GND: ground,
      'GND.2': ground,
      'GND.3': ground,
      'GND.4': ground,
    },
    joins: [
      ['GND', 'GND.2', 'GND.3', 'GND.4'],
      ['3V3', '3V3.2', '3V3.3'],
    ],
  },
  {
    id: 'esp32-c3-supermini',
    name: 'ESP32-C3 Super Mini',
    short: 'ESP32-C3',
    ref: 'U',
    group: 'Boards',
    words: 'esp32 c3 supermini super mini risc-v wifi bluetooth iot board microcontroller mikrokontroler papan small',
    about: 'Small ESP32-C3 with Wi-Fi and Bluetooth LE, 3.3 V, 13 pins.',
    chip: { name: 'ESP32-C3', fqbn: 'esp32:esp32:nologo_esp32c3_super_mini', runs: 'esp' },
    draws: 100,
    plugs: true,
    pins: {
      ...pins(3.3, 3.6, `
        0 0 pwm adc
        1 1 pwm adc
        2 2 pwm adc !Has to be high while the board starts.
        3 3 pwm adc
        4 4 pwm adc sck
        5 5 pwm miso
        6 6 pwm mosi
        7 7 pwm cs
        8 8 pwm sda !Also the blue lamp of the board, lit when it is low. It has to be high while the board starts.
        9 9 pwm scl !Also the BOOT button. It has to be high while the board starts.
        10 10 pwm
        20 20 pwm rx
        21 21 pwm tx`),
      '5V': gives(5),
      '3V3': gives(3.3),
      GND: ground,
    },
  },
]
