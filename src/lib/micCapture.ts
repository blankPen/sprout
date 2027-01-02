export interface MicCapture {
  stop(): void;
}

const TARGET_RATE = 16000;

const WORKLET_SOURCE = `
class SproutPcmTap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.chunkSize = options.processorOptions.chunkSize || 4096;
    this.buffer = new Float32Array(this.chunkSize);
    this.filled = 0;
  }
  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) return true;
    let offset = 0;
    while (offset < channel.length) {
      const take = Math.min(this.chunkSize - this.filled, channel.length - offset);
      this.buffer.set(channel.subarray(offset, offset + take), this.filled);
      this.filled += take;
      offset += take;
      if (this.filled >= this.chunkSize) {
        const out = this.buffer;
        this.buffer = new Float32Array(this.chunkSize);
        this.filled = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('sprout-pcm-tap', SproutPcmTap);
`;

function resampleLinear(input: Float32Array, fromRate: number, toRate: number, state: { prev: number; phase: number }): Float32Array {
  const step = fromRate / toRate;
  const src = new Float32Array(input.length + 1);
  src[0] = state.prev;
  src.set(input, 1);
  const out: number[] = [];
  let pos = state.phase;
  while (pos < src.length) {
    const i = Math.floor(pos);
    const frac = pos - i;
    const a = src[i];
    const b = i + 1 < src.length ? src[i + 1] : a;
    out.push(a + (b - a) * frac);
    pos += step;
  }
  state.phase = pos - src.length;
  state.prev = input.length > 0 ? input[input.length - 1] : state.prev;
  return Float32Array.from(out);
}

/** Opens the microphone and streams mono 16 kHz Float32 chunks (~100 ms each). */
export async function startMicCapture(onChunk: (samples: Float32Array) => void): Promise<MicCapture> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('mic-unsupported');
  }
  if (window.isSecureContext === false) {
    throw new Error('mic-insecure');
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    // Some Android WebViews reject the processed-audio constraints outright; retry with plain audio.
    const name = err instanceof Error ? err.name : '';
    if (name === 'OverconstrainedError' || name === 'TypeError') {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } else {
      throw err;
    }
  }
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('mic-unsupported');
  }
  let ctx: AudioContext;
  try {
    ctx = new Ctor({ sampleRate: TARGET_RATE });
  } catch {
    ctx = new Ctor();
  }
  try {
    await ctx.resume();
  } catch {
    /* some browsers resume implicitly on the first chunk */
  }
  const source = ctx.createMediaStreamSource(stream);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const state = { prev: 0, phase: 1 };
  let pending = new Float32Array(0);
  let stopped = false;
  let workletNode: AudioWorkletNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let workletUrl: string | null = null;

  function handleInput(raw: Float32Array): void {
    if (stopped) return;
    let chunk: Float32Array;
    if (ctx.sampleRate === TARGET_RATE) {
      chunk = new Float32Array(raw);
    } else {
      chunk = resampleLinear(raw, ctx.sampleRate, TARGET_RATE, state);
    }
    if (chunk.length === 0) return;
    const merged = new Float32Array(pending.length + chunk.length);
    merged.set(pending);
    merged.set(chunk, pending.length);
    let offset = 0;
    while (merged.length - offset >= 1600) {
      onChunk(merged.slice(offset, offset + 1600));
      offset += 1600;
    }
    pending = merged.slice(offset);
  }

  let usingWorklet = false;
  if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    try {
      workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(workletUrl);
      workletNode = new AudioWorkletNode(ctx, 'sprout-pcm-tap', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        processorOptions: { chunkSize: Math.max(1024, Math.round(ctx.sampleRate / 10)) },
      });
      workletNode.port.onmessage = (ev: MessageEvent<Float32Array>) => handleInput(ev.data);
      source.connect(workletNode);
      workletNode.connect(mute);
      mute.connect(ctx.destination);
      usingWorklet = true;
    } catch {
      usingWorklet = false;
    }
  }
  if (!usingWorklet) {
    processor = ctx.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (ev) => handleInput(new Float32Array(ev.inputBuffer.getChannelData(0)));
    source.connect(processor);
    processor.connect(mute);
    mute.connect(ctx.destination);
  }

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        if (pending.length > 0) onChunk(pending.slice());
      } catch {
        /* ignore flush errors on teardown */
      }
      pending = new Float32Array(0);
      if (workletNode) workletNode.port.onmessage = null;
      if (processor) processor.onaudioprocess = null;
      try {
        source.disconnect();
        workletNode?.disconnect();
        processor?.disconnect();
        mute.disconnect();
      } catch {
        /* already disconnected */
      }
      if (workletUrl) URL.revokeObjectURL(workletUrl);
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}
