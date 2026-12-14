export const DEFAULT_PAUSE_AFTER_IDLE_ROUNDS = 2;

export const IDLE_PAUSE_NOTICE =
  '🌾 The tumbleweeds are winning. Type **play** to start a new round.';

export function isPlayRequest(content: string): boolean {
  return content.trim().toLowerCase() === 'play';
}

export function readIdleRounds(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function isIdlePaused(
  idleRounds: number,
  threshold = DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
): boolean {
  return threshold > 0 && idleRounds >= threshold;
}

export function nextIdleRounds(
  idleRounds: number,
  hadValidPlay: boolean,
  threshold = DEFAULT_PAUSE_AFTER_IDLE_ROUNDS,
): number {
  return hadValidPlay || threshold === 0 ? 0 : Math.min(idleRounds + 1, threshold);
}
