import type { Data } from './protocol.js';
// Use the interval between completed visible text blocks only when exactly one
// provider message contributed the documented output-token count.
export class StreamSample {
  private first = 0;
  private last = 0;
  private chunks = 0;
  private excluded = false;
  private messages = 0;
  chunk() {
    const now = performance.now();
    if (!this.chunks) this.first = now;
    this.last = now;
    this.chunks++;
  }
  message() {
    this.messages++;
  }
  exclude() {
    this.excluded = true;
  }
  metric(count: unknown): Data {
    const ms = this.last - this.first;
    if (
      this.excluded ||
      this.messages !== 1 ||
      this.chunks < 3 ||
      ms < 250 ||
      typeof count !== 'number' ||
      !Number.isFinite(count) ||
      count <= 0
    )
      return {};
    return {
      tokensPerSecond: Math.round((count * 10000) / ms) / 10,
      sampleMs: Math.round(ms),
      sampleTokens: count,
      rateMethod: 'observed_text_stream',
    };
  }
}
