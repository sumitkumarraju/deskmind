type WithSink = AudioContextOptions & { sinkId?: { type: 'none' } };

/**
 * An AudioContext that only records. A context normally runs on the speakers' clock, so a stuck or
 * unplugged output freezes it and the recording is empty. With no output it keeps its own clock.
 * Browsers without sinkId ignore the option.
 */
export function recordingContext(options: AudioContextOptions = {}): AudioContext {
  return new AudioContext({ ...options, sinkId: { type: 'none' } } as WithSink);
}
