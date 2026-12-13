export type GestureType =
  | 'NONE'
  | 'OPEN_PALM_UP'
  | 'PALM_DOWN'
  | 'THUMBS_UP'
  | 'OK_SIGN'
  | 'ROCK_HORNS'
  | 'POINTING_UP'
  | 'VICTORY';

export type FsmState = 'IDLE' | 'BUBBLE' | 'FORMED' | 'FALLING';

export type FormedShape =
  | 'TREE'
  | 'GIFT_BOX'
  | 'RUDOLPH'
  | 'SANTA_FACE'
  | 'SNOWMAN'
  | 'SLEIGH';

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
}

export interface FaceAnchor {
  detected: boolean;
  centerX: number;
  centerY: number;
  centerZ: number;
  noseX: number;
  noseY: number;
  noseZ: number;
  foreheadX: number;
  foreheadY: number;
  foreheadZ: number;
  uvCenterX: number;
  uvCenterY: number;
  uvJawLeftX: number;
  uvJawLeftY: number;
  uvJawRightX: number;
  uvJawRightY: number;
  uvCheekLeftX: number;
  uvCheekLeftY: number;
  uvCheekRightX: number;
  uvCheekRightY: number;
  uvEyeLeftX: number;
  uvEyeLeftY: number;
  uvEyeRightX: number;
  uvEyeRightY: number;
  uvAppleLeftX: number;
  uvAppleLeftY: number;
  uvAppleRightX: number;
  uvAppleRightY: number;
  uvChinX: number;
  uvChinY: number;
  uvFaceWidth: number;
  uvFaceHeight: number;
  scale: number;
  roll: number;
  yaw: number;
  pitch: number;
}

export interface HandAnchor {
  detected: boolean;
  worldX: number;
  worldY: number;
  worldZ: number;
  palmX: number;
  palmY: number;
  palmZ: number;
  scale: number;
}

export interface ShapeTemplate {
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  meta: Uint8Array;
}
