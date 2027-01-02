import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VoiceMicError, startVoiceSession } from '../lib/voiceEngine';
import type { VoiceSessionController } from '../lib/voiceEngine';
import { parseVoiceText } from '../lib/voiceParse';
import type { VoiceParseResult } from '../lib/voiceParse';
import type { MicProblem, MicProblemKind } from '../lib/micError';

export type VoicePhase = 'idle' | 'starting' | 'listening' | 'stopping' | 'error';

export interface VoiceDictation {
  phase: VoicePhase;
  transcript: string;
  parsed: VoiceParseResult | null;
  error: string | null;
  errorKind: MicProblemKind | null;
  errorSteps: string[];
  start: () => Promise<void>;
  stop: () => Promise<void>;
  cancel: () => void;
}

const ENGINE_ERROR: MicProblem = { kind: 'unknown', message: '语音引擎没能准备好，请再试一次。', steps: [] };

function engineProblem(err: unknown): MicProblem {
  if (err instanceof VoiceMicError) return err.problem;
  return ENGINE_ERROR;
}

export function useVoiceDictation(opts: { today: string; birthDate: string }): VoiceDictation {
  const { today, birthDate } = opts;
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [transcript, setTranscript] = useState('');
  const [problem, setProblem] = useState<MicProblem | null>(null);
  const controllerRef = useRef<VoiceSessionController | null>(null);
  const runRef = useRef(0);

  const reset = useCallback(() => {
    runRef.current += 1;
    controllerRef.current?.cancel();
    controllerRef.current = null;
    setPhase('idle');
    setTranscript('');
    setProblem(null);
  }, []);

  const start = useCallback(async () => {
    runRef.current += 1;
    const run = runRef.current;
    controllerRef.current?.cancel();
    controllerRef.current = null;
    setTranscript('');
    setProblem(null);
    setPhase('starting');
    try {
      const controller = await startVoiceSession((text) => {
        if (runRef.current === run) setTranscript(text);
      });
      if (runRef.current !== run) {
        controller.cancel();
        return;
      }
      controllerRef.current = controller;
      setPhase('listening');
    } catch (err) {
      if (runRef.current !== run) return;
      setProblem(engineProblem(err));
      setPhase('error');
    }
  }, []);

  const stop = useCallback(async () => {
    const controller = controllerRef.current;
    if (!controller) return;
    const run = runRef.current;
    setPhase('stopping');
    try {
      const finalText = await controller.stop();
      if (runRef.current !== run) return;
      controllerRef.current = null;
      setTranscript(finalText);
      setPhase('idle');
    } catch (err) {
      if (runRef.current !== run) return;
      controllerRef.current = null;
      setProblem(engineProblem(err));
      setPhase('error');
    }
  }, []);

  useEffect(
    () => () => {
      runRef.current += 1;
      controllerRef.current?.cancel();
      controllerRef.current = null;
    },
    [],
  );

  const parsed = useMemo(() => {
    if (!transcript.trim()) return null;
    return parseVoiceText(transcript, { today, birthDate });
  }, [transcript, today, birthDate]);

  return {
    phase,
    transcript,
    parsed,
    error: problem?.message ?? null,
    errorKind: problem?.kind ?? null,
    errorSteps: problem?.steps ?? [],
    start,
    stop,
    cancel: reset,
  };
}
