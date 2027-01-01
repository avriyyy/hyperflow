import { parentPort } from 'node:worker_threads'
import './node'
import { thread } from './thread'

const port = parentPort!
port.on('message', thread({ post: (t) => port.postMessage(t), close: () => port.close() }))
