import fs from 'fs';
import path from 'path';
import Interactables from './index.js';

// Every interactable module in this folder should be exported from index.js,
// so GameMap.initPlugins can reach it. Catches a new plugin file that was
// never registered.

const moduleFiles = fs.readdirSync(__dirname)
  .filter(f => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'index.js');

describe('Interactables index', () => {
  test('exports one class per interactable module', () => {
    expect(Object.keys(Interactables)).toHaveLength(moduleFiles.length);
  });

  test.each(moduleFiles)('%s is exported', async (file) => {
    const mod = await import(path.join(__dirname, file));
    expect(Object.values(Interactables)).toContain(mod.default);
  });

  test('every export is a plugin constructed with the scene', () => {
    const scene = { game: { config: { debug: { console: {} } } } };
    for (const Plugin of Object.values(Interactables)) {
      expect(typeof Plugin).toBe('function');
      const plugin = new Plugin(scene);
      expect(plugin.scene).toBe(scene);
      expect(typeof plugin.init).toBe('function');
    }
  });
});
