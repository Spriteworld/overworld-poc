/**
 * Where character serves `worlds/_base` (the battle and evolution scenes' basePath). Its own module because
 * Jest can't read `import.meta` (jest.config.js maps it to `__mocks__/assetsBase.js`).
 */
export const ASSETS_BASE = import.meta.env?.VITE_ASSETS_URL ?? '/';
