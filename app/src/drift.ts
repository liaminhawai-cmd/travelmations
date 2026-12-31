/** How much to hurry or dawdle, to end up level with the song. Never backwards. */
export const drift = (ahead: number, dt: number) => (Math.abs(ahead) < 0.01 ? 0 : Math.sign(ahead) * Math.min(Math.abs(ahead), dt * (ahead > 0 ? Math.max(0.45, ahead / 3) : 0.45) * Math.min(1, Math.abs(ahead) / 0.2)));
