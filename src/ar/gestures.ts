import type { GestureType, Landmark3D } from './types';

function dist3(a: Landmark3D, b: Landmark3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z - b.z) * 0.65;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function dist2(a: Landmark3D, b: Landmark3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Classifies one 21-point MediaPipe hand into:
 * - OPEN_PALM_UP: Open palm facing camera / upright (Gather particles)
 * - PALM_DOWN: Open/flat hand with palm facing downward (Gravity drop & scatter)
 * - OK_SIGN: Thumb tip + Index tip touching, other 3 fingers extended
 * - ROCK_HORNS: Index + Pinky extended, Middle + Ring curled
 * - POINTING_UP: Index extended upward, other 3 fingers curled
 * - THUMBS_UP: Thumb extended upward, other 4 fingers curled
 */
export function classifyHandGesture(
  landmarks: Landmark3D[],
  handedness?: string
): GestureType {
  if (landmarks.length < 21) return 'NONE';

  const wrist = landmarks[0];
  const thumbMCP = landmarks[2];
  const thumbIP = landmarks[3];
  const thumbTip = landmarks[4];

  const indexMCP = landmarks[5];
  const indexPIP = landmarks[6];
  const indexTip = landmarks[8];

  const middleMCP = landmarks[9];
  const middlePIP = landmarks[10];
  const middleTip = landmarks[12];

  const ringMCP = landmarks[13];
  const ringPIP = landmarks[14];
  const ringTip = landmarks[16];

  const pinkyMCP = landmarks[17];
  const pinkyPIP = landmarks[18];
  const pinkyTip = landmarks[20];

  const handScale = Math.max(dist2(wrist, middleMCP), 0.04);

  const isExtended = (mcp: Landmark3D, pip: Landmark3D, tip: Landmark3D): boolean => {
    const wTip = dist3(wrist, tip);
    const wPip = dist3(wrist, pip);
    const mcpTip = dist3(mcp, tip);
    return wTip > wPip * 1.1 && mcpTip > handScale * 0.6;
  };

  const isCurled = (mcp: Landmark3D, pip: Landmark3D, tip: Landmark3D): boolean => {
    const wTip = dist3(wrist, tip);
    const wPip = dist3(wrist, pip);
    const mcpTip = dist3(mcp, tip);
    return wTip < wPip * 1.12 || mcpTip < handScale * 0.68;
  };

  const indexExt = isExtended(indexMCP, indexPIP, indexTip);
  const middleExt = isExtended(middleMCP, middlePIP, middleTip);
  const ringExt = isExtended(ringMCP, ringPIP, ringTip);
  const pinkyExt = isExtended(pinkyMCP, pinkyPIP, pinkyTip);

  const indexCurled = isCurled(indexMCP, indexPIP, indexTip);
  const middleCurled = isCurled(middleMCP, middlePIP, middleTip);
  const ringCurled = isCurled(ringMCP, ringPIP, ringTip);
  const pinkyCurled = isCurled(pinkyMCP, pinkyPIP, pinkyTip);

  // 1. OK Sign: Thumb tip touching Index tip, Middle/Ring/Pinky extended
  const pinchRatio = dist2(thumbTip, indexTip) / handScale;
  if (pinchRatio < 0.45 && middleExt && ringExt && pinkyExt) {
    return 'OK_SIGN';
  }

  // 2. Open Hand orientation check: Open Palm Up vs Palm Facing Down
  const fourFingersOpen = indexExt && middleExt && ringExt && pinkyExt;
  const threeOrMoreOpen =
    (indexExt ? 1 : 0) +
      (middleExt ? 1 : 0) +
      (ringExt ? 1 : 0) +
      (pinkyExt ? 1 : 0) >=
    3;

  if (threeOrMoreOpen) {
    const avgTipY =
      (indexTip.y + middleTip.y + ringTip.y + pinkyTip.y) * 0.25;
    const avgMcpY =
      (indexMCP.y + middleMCP.y + ringMCP.y + pinkyMCP.y) * 0.25;

    // 3D palm normal Y component (positive Y points downward in image coords)
    const v1x = indexMCP.x - wrist.x;
    const v1y = indexMCP.y - wrist.y;
    const v1z = indexMCP.z - wrist.z;
    const v2x = pinkyMCP.x - wrist.x;
    const v2y = pinkyMCP.y - wrist.y;
    const v2z = pinkyMCP.z - wrist.z;
    // Cross product v1 x v2
    let ny = v1z * v2x - v1x * v2z;
    // Flip sign based on handedness so ny > 0 means palm faces downward
    if (handedness === 'Left') {
      ny = -ny;
    }
    const normLen = Math.hypot(
      v1y * v2z - v1z * v2y,
      ny,
      v1x * v2y - v1y * v2x
    );
    const palmDownNormal = normLen > 1e-4 ? ny / normLen : 0;

    // Palm facing downward: wrist/knuckles above fingertips in Y, OR flat hand with palm normal pointing down
    const tipsBelowKnuckles =
      avgTipY > avgMcpY + handScale * 0.14 &&
      avgTipY > wrist.y + handScale * 0.16;
    const horizontalPalmDown =
      Math.abs(avgTipY - wrist.y) < handScale * 0.55 && palmDownNormal > 0.42;

    if (tipsBelowKnuckles || horizontalPalmDown) {
      return 'PALM_DOWN';
    }

    // Open palm upright / facing camera
    if (
      fourFingersOpen &&
      avgTipY < avgMcpY - handScale * 0.08 &&
      avgTipY < wrist.y
    ) {
      return 'OPEN_PALM_UP';
    }
  }

  // 3. Victory / Peace Sign (Index + Middle extended in V, Ring + Pinky curled)
  if (indexExt && middleExt && ringCurled && pinkyCurled) {
    return 'VICTORY';
  }

  // 4. Rock / Horns Sign (Index + Pinky up, Middle + Ring curled)
  if (indexExt && pinkyExt && middleCurled && ringCurled) {
    return 'ROCK_HORNS';
  }

  // 5. Pointing Up (Index finger only up)
  if (
    indexExt &&
    middleCurled &&
    ringCurled &&
    pinkyCurled &&
    indexTip.y < indexPIP.y &&
    indexTip.y < indexMCP.y - handScale * 0.35 &&
    indexTip.y < thumbTip.y
  ) {
    return 'POINTING_UP';
  }

  // 6. Thumbs Up (Thumb pointing upward, 4 fingers curled)
  const thumbOut = dist2(thumbTip, indexMCP) > handScale * 0.56;
  const thumbExtended = dist2(thumbTip, wrist) > dist2(thumbIP, wrist) * 0.98;
  const thumbPointingUp =
    thumbTip.y < thumbMCP.y - handScale * 0.25 &&
    thumbTip.y < indexMCP.y &&
    thumbTip.y < middleMCP.y;

  if (
    thumbOut &&
    thumbExtended &&
    thumbPointingUp &&
    indexCurled &&
    middleCurled &&
    ringCurled &&
    pinkyCurled
  ) {
    return 'THUMBS_UP';
  }

  return 'NONE';
}

export function pickBestHandGesture(
  hands: Landmark3D[][] | undefined,
  handednesses?: Array<Array<{ categoryName?: string }>>
): { gesture: GestureType; handIndex: number } {
  if (!hands || hands.length === 0) {
    return { gesture: 'NONE', handIndex: -1 };
  }
  for (let i = 0; i < hands.length; i++) {
    const label = handednesses?.[i]?.[0]?.categoryName;
    const g = classifyHandGesture(hands[i], label);
    if (g !== 'NONE') {
      return { gesture: g, handIndex: i };
    }
  }
  return { gesture: 'NONE', handIndex: 0 };
}

/**
 * Detects pinch (thumb tip 4 & index tip 8 within normalized threshold < 0.05)
 * across any visible hand for Stage 3 object grab & drag.
 */
export function detectPinchOnHands(
  hands: Landmark3D[][] | undefined,
  threshold = 0.05
): { pinching: boolean; normDist: number; landmark: Landmark3D | null } {
  if (!hands || hands.length === 0) {
    return { pinching: false, normDist: 1, landmark: null };
  }

  let bestDist = 1;
  let bestMid: Landmark3D | null = null;

  for (let i = 0; i < hands.length; i++) {
    const lm = hands[i];
    if (lm.length < 21) continue;
    const thumb = lm[4];
    const index = lm[8];
    const d = dist2(thumb, index);
    if (d < bestDist) {
      bestDist = d;
      bestMid = {
        x: (thumb.x + index.x) * 0.5,
        y: (thumb.y + index.y) * 0.5,
        z: (thumb.z + index.z) * 0.5,
      };
    }
  }

  return {
    pinching: bestDist < threshold,
    normDist: bestDist,
    landmark: bestMid,
  };
}

/**
 * Debounces gesture transitions (~300ms hold with 100ms micro-flicker grace).
 */
export class GestureDebouncer {
  private candidate: GestureType = 'NONE';
  private candidateStartMs = 0;
  private lastCandidateSeenMs = 0;
  private emittedGesture: GestureType = 'NONE';

  private readonly holdMs = 300;
  private readonly jitterGraceMs = 100;

  update(
    rawGesture: GestureType,
    nowMs: number
  ): { triggeredGesture: GestureType | null; heldGesture: GestureType } {
    if (rawGesture !== 'NONE') {
      if (rawGesture === this.candidate) {
        this.lastCandidateSeenMs = nowMs;
      } else {
        this.candidate = rawGesture;
        this.candidateStartMs = nowMs;
        this.lastCandidateSeenMs = nowMs;
      }

      if (
        nowMs - this.candidateStartMs >= this.holdMs &&
        this.emittedGesture !== this.candidate
      ) {
        this.emittedGesture = this.candidate;
        return {
          triggeredGesture: this.candidate,
          heldGesture: this.candidate,
        };
      }
      return {
        triggeredGesture: null,
        heldGesture:
          nowMs - this.candidateStartMs >= this.holdMs
            ? this.candidate
            : 'NONE',
      };
    }

    if (
      this.candidate !== 'NONE' &&
      nowMs - this.lastCandidateSeenMs > this.jitterGraceMs
    ) {
      this.candidate = 'NONE';
      this.emittedGesture = 'NONE';
    }

    return { triggeredGesture: null, heldGesture: 'NONE' };
  }

  reset(): void {
    this.candidate = 'NONE';
    this.emittedGesture = 'NONE';
    this.candidateStartMs = 0;
    this.lastCandidateSeenMs = 0;
  }
}
