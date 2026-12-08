import { getDefaultMartItems, resolveItemId } from '../../data/itemDefs.js';
import ChoicePrompt from '../../utilities/ChoicePrompt.js';

export default {
  open_shop(runner, cmd) {
    const rawItems = cmd.items ?? null;
    const items = rawItems
      ? rawItems.map(i => resolveItemId(i)).filter(id => id != null)
      : getDefaultMartItems();

    // Listen before emitting: at instant text speed textbox-ready fires inside the emit.
    runner._scene.game.events.once('textbox-ready', () => {
      runner._scene.game.events.emit('textbox-intercept');
      const uiScene = runner._scene.scene.get('OverworldUI');

      new ChoicePrompt(uiScene ?? runner._scene, ['BUY', 'SELL', 'CANCEL'], (idx) => {
        runner._scene.game.events.emit('textbox-disable');

        if (idx === 0) {
          runner._scene.game.events.emit('shop-open', { items });
          runner._scene.game.events.once('shop-close', () => runner._step());
        } else if (idx === 1) {
          runner._scene.game.events.emit('textbox-changedata', "I can't do that yet.");
          runner._scene.game.events.once('textbox-disable', () => runner._step());
        } else {
          runner._step();
        }
      });
    });
    runner._scene.game.events.emit('textbox-changedata', 'How may I help you?');
  },
};
