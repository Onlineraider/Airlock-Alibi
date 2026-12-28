// The flashlight of a 3D match: living players only see what lies in a cone ahead
// of them, plus whoever is right next to them. The host picks the mode; the
// simulation enforces it, so switching your own screen to the 2D view does not
// widen what you are told.

/** Half the opening angle. A little more than the 3D camera shows side to side. */
export const CONE_HALF = 0.87;          // about 50 degrees
/** Extra for humans, whose direction reaches the authority a moment late. */
export const CONE_SLACK = 0.14;
/** Whoever is this close is noticed even from behind. */
export const CONE_NEAR = 70;

/** The angle from a to b, -PI..PI. */
export const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function inCone(ox: number, oy: number, aim: number, x: number, y: number, half = CONE_HALF): boolean {
  const dx = x - ox, dy = y - oy;
  if (dx * dx + dy * dy <= CONE_NEAR * CONE_NEAR) return true;
  return Math.abs(turnBetween(aim, Math.atan2(dy, dx))) <= half;
}
