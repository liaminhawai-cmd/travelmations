import { analyse } from './beats';
onmessage = (e: MessageEvent<{ x: Float32Array; rate: number }>) => postMessage(analyse(e.data.x, e.data.rate));
