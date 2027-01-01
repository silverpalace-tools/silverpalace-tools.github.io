export interface Char3DModelMeta {
  file: string;
  sizeLabel: string;
  trisLabel: string;
  hasExpressions: boolean;
}

/**
 * Registry of playable characters with exported Draco + WebP 3D models
 * and facial expression morph targets under public/assets/char3d/<charId>.glb.
 */
export const CHAR_3D_MODELS: Record<number, Char3DModelMeta> = {
  1001: {
    file: 'assets/char3d/1001.glb',
    sizeLabel: '1.7 MB',
    trisLabel: '111k tris',
    hasExpressions: true,
  },
  1002: {
    file: 'assets/char3d/1002.glb',
    sizeLabel: '1.6 MB',
    trisLabel: '114k tris',
    hasExpressions: true,
  },
  1003: {
    file: 'assets/char3d/1003.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '72k tris',
    hasExpressions: true,
  },
  1004: {
    file: 'assets/char3d/1004.glb',
    sizeLabel: '1.6 MB',
    trisLabel: '93k tris',
    hasExpressions: true,
  },
  1005: {
    file: 'assets/char3d/1005.glb',
    sizeLabel: '1.2 MB',
    trisLabel: '76k tris',
    hasExpressions: true,
  },
  1006: {
    file: 'assets/char3d/1006.glb',
    sizeLabel: '1.4 MB',
    trisLabel: '82k tris',
    hasExpressions: true,
  },
  1007: {
    file: 'assets/char3d/1007.glb',
    sizeLabel: '1.4 MB',
    trisLabel: '77k tris',
    hasExpressions: true,
  },
  1008: {
    file: 'assets/char3d/1008.glb',
    sizeLabel: '1.7 MB',
    trisLabel: '108k tris',
    hasExpressions: true,
  },
  1009: {
    file: 'assets/char3d/1009.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '85k tris',
    hasExpressions: true,
  },
  1010: {
    file: 'assets/char3d/1010.glb',
    sizeLabel: '3.6 MB',
    trisLabel: '124k tris',
    hasExpressions: true,
  },
  1011: {
    file: 'assets/char3d/1011.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '100k tris',
    hasExpressions: true,
  },
  1013: {
    file: 'assets/char3d/1013.glb',
    sizeLabel: '1.6 MB',
    trisLabel: '104k tris',
    hasExpressions: true,
  },
  1014: {
    file: 'assets/char3d/1014.glb',
    sizeLabel: '1.8 MB',
    trisLabel: '105k tris',
    hasExpressions: true,
  },
  1016: {
    file: 'assets/char3d/1016.glb',
    sizeLabel: '1.6 MB',
    trisLabel: '105k tris',
    hasExpressions: true,
  },
  1501: {
    file: 'assets/char3d/1501.glb',
    sizeLabel: '2.3 MB',
    trisLabel: '119k tris',
    hasExpressions: true,
  },
  1502: {
    file: 'assets/char3d/1502.glb',
    sizeLabel: '2.6 MB',
    trisLabel: '243k tris',
    hasExpressions: true,
  },
  1503: {
    file: 'assets/char3d/1503.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '97k tris',
    hasExpressions: true,
  },
  1504: {
    file: 'assets/char3d/1504.glb',
    sizeLabel: '2.4 MB',
    trisLabel: '184k tris',
    hasExpressions: true,
  },
  1505: {
    file: 'assets/char3d/1505.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '108k tris',
    hasExpressions: true,
  },
  1507: {
    file: 'assets/char3d/1507.glb',
    sizeLabel: '1.7 MB',
    trisLabel: '112k tris',
    hasExpressions: true,
  },
  1509: {
    file: 'assets/char3d/1509.glb',
    sizeLabel: '1.5 MB',
    trisLabel: '122k tris',
    hasExpressions: true,
  },
};
